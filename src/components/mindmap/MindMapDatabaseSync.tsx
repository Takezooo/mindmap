"use client";

import { useEffect, useRef, useState } from "react";

import { createClient } from "@/lib/supabase/client";
import { useMindMapStore } from "@/stores/mindmap-store";

type StoreState = ReturnType<typeof useMindMapStore.getState>;

type MindMapNodes = StoreState["nodes"];
type MindMapEdges = StoreState["edges"];

type MindMapRow = {
	id: string;
	title: string;
	folder_id: string | null;
	nodes: unknown;
	edges: unknown;
};

type SyncStatus = "loading" | "saving" | "saved" | "error";

type LocalDraft = {
	version: 1;
	mapId: string;
	revision: number;
	syncedRevision: number;
	nodes: MindMapNodes;
	edges: MindMapEdges;
};

const SELECT_COLUMNS = "id,title,folder_id,nodes,edges";

type PlantActivityType =
	| "node_created"
	| "node_deleted"
	| "title_changed"
	| "description_changed"
	| "color_changed"
	| "shape_changed"
	| "edge_created"
	| "edge_deleted";

type PlantActivity = {
	activityType: PlantActivityType;
	entityKey: string;
};

const REWARDED_NODE_PROPERTIES = [
	"title",
	"description",
	"color",
	"shape",
] as const;

type RewardedNodeProperty = (typeof REWARDED_NODE_PROPERTIES)[number];

const NODE_PROPERTY_ACTIVITY: Record<RewardedNodeProperty, PlantActivityType> =
	{
		title: "title_changed",
		description: "description_changed",
		color: "color_changed",
		shape: "shape_changed",
	};

function isRewardableNode(node: MindMapNodes[number]) {
	return node.type !== "note";
}

function getNodeDataValue(
	node: MindMapNodes[number],
	key: RewardedNodeProperty | "parentId",
): unknown {
	return (node.data as Record<string, unknown> | undefined)?.[key];
}

function valuesAreEqual(left: unknown, right: unknown) {
	return JSON.stringify(left) === JSON.stringify(right);
}

function getEdgeConnectionKey(edge: MindMapEdges[number]) {
	return `${edge.source}->${edge.target}`;
}

function getPlantActivities(
	previousNodes: MindMapNodes,
	previousEdges: MindMapEdges,
	nextNodes: MindMapNodes,
	nextEdges: MindMapEdges,
): PlantActivity[] {
	const activities: PlantActivity[] = [];

	const previousNodeMap = new Map(previousNodes.map((node) => [node.id, node]));
	const nextNodeMap = new Map(nextNodes.map((node) => [node.id, node]));

	// Node creation and changes to explicitly rewarded properties.
	for (const node of nextNodes) {
		if (!isRewardableNode(node)) continue;

		const previous = previousNodeMap.get(node.id);

		if (!previous) {
			activities.push({
				activityType: "node_created",
				entityKey: `node-created:${node.id}`,
			});
			continue;
		}

		if (!isRewardableNode(previous)) continue;

		for (const property of REWARDED_NODE_PROPERTIES) {
			const previousValue = getNodeDataValue(previous, property);
			const nextValue = getNodeDataValue(node, property);

			if (!valuesAreEqual(previousValue, nextValue)) {
				activities.push({
					activityType: NODE_PROPERTY_ACTIVITY[property],
					entityKey: `node-${property}:${node.id}`,
				});
			}
		}
	}

	// Node deletion. Notes do not generate growth.
	for (const node of previousNodes) {
		if (isRewardableNode(node) && !nextNodeMap.has(node.id)) {
			activities.push({
				activityType: "node_deleted",
				entityKey: `node-deleted:${node.id}`,
			});
		}
	}

	const previousEdgeMap = new Map(previousEdges.map((edge) => [edge.id, edge]));
	const nextEdgeMap = new Map(nextEdges.map((edge) => [edge.id, edge]));

	// Edge creation. Both endpoints must have existed before the save.
	// This excludes edges automatically created with a new node.
	for (const edge of nextEdges) {
		const previous = previousEdgeMap.get(edge.id);

		const isNewEdge =
			!previous ||
			getEdgeConnectionKey(previous) !== getEdgeConnectionKey(edge);

		if (!isNewEdge) continue;

		const sourceExistedBefore = previousNodeMap.has(edge.source);
		const targetExistedBefore = previousNodeMap.has(edge.target);
		const sourceExistsNow = nextNodeMap.has(edge.source);
		const targetExistsNow = nextNodeMap.has(edge.target);

		if (
			!sourceExistedBefore ||
			!targetExistedBefore ||
			!sourceExistsNow ||
			!targetExistsNow
		) {
			continue;
		}

		const previousTarget = previousNodeMap.get(edge.target);
		const nextTarget = nextNodeMap.get(edge.target);

		if (!previousTarget || !nextTarget) continue;

		const previousParentId = getNodeDataValue(previousTarget, "parentId");
		const nextParentId = getNodeDataValue(nextTarget, "parentId");

		// Ignore an automatic edge created because the target was moved
		// beneath a parent node that was itself just created.
		if (
			typeof nextParentId === "string" &&
			!previousNodeMap.has(nextParentId)
		) {
			continue;
		}

		// Ignore an automatic replacement edge when the previous parent
		// was deleted during the same operation.
		if (
			typeof previousParentId === "string" &&
			!nextNodeMap.has(previousParentId)
		) {
			continue;
		}

		activities.push({
			activityType: "edge_created",
			entityKey: `edge-created:${edge.id}:${getEdgeConnectionKey(edge)}`,
		});
	}

	// Edge deletion. Both endpoints must still exist after the save.
	// This excludes edges automatically removed with deleted nodes.
	for (const edge of previousEdges) {
		const next = nextEdgeMap.get(edge.id);

		const isDeletedEdge =
			!next || getEdgeConnectionKey(next) !== getEdgeConnectionKey(edge);

		if (!isDeletedEdge) continue;

		const sourceStillExists = nextNodeMap.has(edge.source);
		const targetStillExists = nextNodeMap.has(edge.target);

		if (!sourceStillExists || !targetStillExists) {
			continue;
		}

		const previousTarget = previousNodeMap.get(edge.target);
		const nextTarget = nextNodeMap.get(edge.target);

		if (!previousTarget || !nextTarget) continue;

		const previousParentId = getNodeDataValue(previousTarget, "parentId");
		const nextParentId = getNodeDataValue(nextTarget, "parentId");

		// Ignore an automatic edge removal when the target was assigned
		// to a newly created parent during the same operation.
		if (
			typeof nextParentId === "string" &&
			!previousNodeMap.has(nextParentId)
		) {
			continue;
		}

		// Ignore an edge removal caused by a parent relationship change
		// when the previous parent no longer exists.
		if (
			typeof previousParentId === "string" &&
			!nextNodeMap.has(previousParentId)
		) {
			continue;
		}

		activities.push({
			activityType: "edge_deleted",
			entityKey: `edge-deleted:${edge.id}:${getEdgeConnectionKey(edge)}`,
		});
	}

	return activities;
}

function getErrorMessage(error: unknown) {
	if (typeof error === "object" && error !== null && "message" in error) {
		return String(error.message);
	}

	return "An unexpected error occurred.";
}

function getLocalDraftKey(userId: string, mapId: string) {
	return `mindmap-local-draft:${userId}:${mapId}`;
}

function readLocalDraft(key: string): LocalDraft | null {
	try {
		const raw = window.localStorage.getItem(key);

		if (!raw) {
			return null;
		}

		const parsed = JSON.parse(raw) as Partial<LocalDraft>;

		if (
			parsed.version !== 1 ||
			typeof parsed.mapId !== "string" ||
			!Array.isArray(parsed.nodes) ||
			!Array.isArray(parsed.edges)
		) {
			return null;
		}

		const revision = Number.isFinite(parsed.revision)
			? Math.max(0, Number(parsed.revision))
			: 0;

		const syncedRevision = Number.isFinite(parsed.syncedRevision)
			? Math.max(0, Number(parsed.syncedRevision))
			: 0;

		return {
			version: 1,
			mapId: parsed.mapId,
			revision,
			syncedRevision: Math.min(revision, syncedRevision),
			nodes: parsed.nodes as MindMapNodes,
			edges: parsed.edges as MindMapEdges,
		};
	} catch (error) {
		console.error("Could not read local mind map draft:", error);
		return null;
	}
}

function writeLocalDraft(key: string, draft: LocalDraft) {
	window.localStorage.setItem(key, JSON.stringify(draft));
}

export default function MindMapDatabaseSync() {
	const nodes = useMindMapStore((state) => state.nodes);
	const edges = useMindMapStore((state) => state.edges);

	const setNodes = useMindMapStore((state) => state.setNodes);
	const setEdges = useMindMapStore((state) => state.setEdges);

	const [mapId, setMapId] = useState<string | null>(null);
	const [userId, setUserId] = useState<string | null>(null);

	const [ready, setReady] = useState(false);
	const [status, setStatus] = useState<SyncStatus>("loading");
	const [errorMessage, setErrorMessage] = useState("");

	const localDraftRef = useRef<LocalDraft | null>(null);

	// Serialize cloud saves so older requests cannot overwrite newer ones.
	const saveQueue = useRef<Promise<void>>(Promise.resolve());
	const saveRevision = useRef(0);

	// Incremented whenever Undo/Redo replays graph history.
	// Reward operations capture this value and become invalid after a replay.
	const historyReplayVersionRef = useRef(0);

	const lastSavedGraphRef = useRef<{
		mapId: string;
		nodes: MindMapNodes;
		edges: MindMapEdges;
	} | null>(null);

	const sessionIdRef = useRef<string | null>(null);

	useEffect(() => {
		let cancelled = false;

		async function initialize() {
			try {
				setStatus("loading");

				const supabase = createClient();

				const {
					data: { user },
					error: userError,
				} = await supabase.auth.getUser();

				if (userError) {
					throw userError;
				}

				if (!user) {
					throw new Error("No authenticated user was found.");
				}

				const storageKey = `mindmap-active-map:${user.id}`;

				const localState = useMindMapStore.getState();
				const localNodes = localState.nodes;
				const localEdges = localState.edges;

				let candidateId = window.localStorage.getItem(storageKey);

				if (!candidateId) {
					candidateId = crypto.randomUUID();
					window.localStorage.setItem(storageKey, candidateId);
				}

				let row: MindMapRow | null = null;

				const { data: activeMap, error: activeMapError } = await supabase
					.from("mind_maps")
					.select(SELECT_COLUMNS)
					.eq("id", candidateId)
					.eq("user_id", user.id)
					.maybeSingle();

				if (activeMapError) {
					throw activeMapError;
				}

				if (activeMap) {
					row = activeMap as MindMapRow;
				}

				if (!row) {
					const { data: latestMap, error: latestMapError } = await supabase
						.from("mind_maps")
						.select(SELECT_COLUMNS)
						.eq("user_id", user.id)
						.order("updated_at", {
							ascending: false,
						})
						.limit(1)
						.maybeSingle();

					if (latestMapError) {
						throw latestMapError;
					}

					if (latestMap) {
						row = latestMap as MindMapRow;
					}
				}

				if (!row) {
					const { data: newMap, error: createError } = await supabase
						.from("mind_maps")
						.insert({
							id: candidateId,
							user_id: user.id,
							title: "My First Mind Map",
							nodes: localNodes,
							edges: localEdges,
							viewport: {
								x: 0,
								y: 0,
								zoom: 1,
							},
							theme: "purple",
							is_hidden: false,
						})
						.select(SELECT_COLUMNS)
						.single();

					if (createError) {
						if (createError.code === "23505") {
							const { data: existingMap, error: existingError } = await supabase
								.from("mind_maps")
								.select(SELECT_COLUMNS)
								.eq("id", candidateId)
								.eq("user_id", user.id)
								.maybeSingle();

							if (existingError) {
								throw existingError;
							}

							if (!existingMap) {
								throw createError;
							}

							row = existingMap as MindMapRow;
						} else {
							throw createError;
						}
					} else {
						row = newMap as MindMapRow;
					}
				}

				if (!row) {
					throw new Error("A mind map could not be loaded or created.");
				}

				if (cancelled) {
					return;
				}

				const databaseNodes = Array.isArray(row.nodes)
					? (row.nodes as MindMapNodes)
					: [];

				const databaseEdges = Array.isArray(row.edges)
					? (row.edges as MindMapEdges)
					: [];

				const draftKey = getLocalDraftKey(user.id, row.id);
				const existingDraft = readLocalDraft(draftKey);

				const matchingDraft =
					existingDraft?.mapId === row.id ? existingDraft : null;

				const hasUnsynchronizedDraft =
					matchingDraft !== null &&
					matchingDraft.revision > matchingDraft.syncedRevision;

				let selectedNodes: MindMapNodes;
				let selectedEdges: MindMapEdges;

				if (hasUnsynchronizedDraft && matchingDraft) {
					selectedNodes = matchingDraft.nodes;
					selectedEdges = matchingDraft.edges;
				} else if (databaseNodes.length > 0) {
					selectedNodes = databaseNodes;
					selectedEdges = databaseEdges;
				} else if (localNodes.length > 0) {
					selectedNodes = localNodes;
					selectedEdges = localEdges;

					const { error: seedError } = await supabase
						.from("mind_maps")
						.update({
							nodes: selectedNodes,
							edges: selectedEdges,
						})
						.eq("id", row.id)
						.eq("user_id", user.id);

					if (seedError) {
						throw seedError;
					}
				} else {
					selectedNodes = databaseNodes;
					selectedEdges = databaseEdges;
				}

				if (cancelled) {
					return;
				}

				const revision = matchingDraft?.revision ?? 0;

				const syncedRevision = hasUnsynchronizedDraft
					? matchingDraft.syncedRevision
					: revision;

				const initialDraft: LocalDraft = {
					version: 1,
					mapId: row.id,
					revision,
					syncedRevision,
					nodes: selectedNodes,
					edges: selectedEdges,
				};

				localDraftRef.current = initialDraft;

				lastSavedGraphRef.current = {
					mapId: row.id,
					nodes: selectedNodes,
					edges: selectedEdges,
				};

				saveRevision.current = 0;
				historyReplayVersionRef.current = 0;
				sessionIdRef.current = crypto.randomUUID();

				try {
					writeLocalDraft(draftKey, initialDraft);
				} catch (storageError) {
					console.error("Could not initialize local draft:", storageError);
				}

				window.localStorage.setItem(storageKey, row.id);

				setNodes(selectedNodes);
				setEdges(selectedEdges);

				const firstRootNode =
					selectedNodes.find((node) => node.data?.parentId == null) ??
					selectedNodes[0] ??
					null;

				setUserId(user.id);
				setMapId(row.id);
				setReady(true);

				window.dispatchEvent(
					new CustomEvent("mindmap:map-loaded", {
						detail: {
							rootNodeId: firstRootNode?.id ?? null,
							mapId: row.id,
							folderId: row.folder_id ?? null,
							title: row.title,
						},
					}),
				);

				setStatus(hasUnsynchronizedDraft ? "saving" : "saved");
				setErrorMessage("");
			} catch (error) {
				console.error("Mind map database initialization failed:", error);

				if (!cancelled) {
					setStatus("error");
					setErrorMessage(getErrorMessage(error));
				}
			}
		}

		void initialize();

		return () => {
			cancelled = true;
		};
	}, [setNodes, setEdges]);

	/*
	 * Undo/Redo changes the graph without representing a new user activity.
	 * Invalidate older saves and reset the reward comparison baseline immediately.
	 */
	useEffect(() => {
		if (!ready || !mapId) return;

		const handleHistoryReplay = () => {
			// Invalidate queued or pending save operations.
			saveRevision.current += 1;

			// Invalidate any reward loop that has not yet completed.
			historyReplayVersionRef.current += 1;

			const currentState = useMindMapStore.getState();

			lastSavedGraphRef.current = {
				mapId,
				nodes: currentState.nodes,
				edges: currentState.edges,
			};
		};

		window.addEventListener("mindmap:history-replay", handleHistoryReplay);

		return () => {
			window.removeEventListener("mindmap:history-replay", handleHistoryReplay);
		};
	}, [ready, mapId]);

	/*
	 * IMMEDIATE LOCAL DRAFT
	 */
	useEffect(() => {
		if (!ready || !mapId || !userId) {
			return;
		}

		const draftKey = getLocalDraftKey(userId, mapId);

		const unsubscribe = useMindMapStore.subscribe((state, previousState) => {
			const nodesChanged = state.nodes !== previousState.nodes;
			const edgesChanged = state.edges !== previousState.edges;

			if (!nodesChanged && !edgesChanged) {
				return;
			}

			const currentDraft = localDraftRef.current;

			if (!currentDraft || currentDraft.mapId !== mapId) {
				return;
			}

			const nextDraft: LocalDraft = {
				...currentDraft,
				revision: currentDraft.revision + 1,
				nodes: state.nodes,
				edges: state.edges,
			};

			localDraftRef.current = nextDraft;

			try {
				writeLocalDraft(draftKey, nextDraft);
			} catch (error) {
				console.error("Local mind map recovery save failed:", error);
				setErrorMessage(
					"Local recovery storage failed. Cloud saving will continue.",
				);
			}
		});

		return unsubscribe;
	}, [ready, mapId, userId]);

	/*
	 * AUTOMATIC CLOUD SAVE
	 *
	 * Wait 800 ms after the most recent graph change.
	 * Local recovery does not depend on this timer.
	 */
	useEffect(() => {
		if (!ready || !mapId || !userId) {
			return;
		}

		const timer = window.setTimeout(() => {
			const draft = localDraftRef.current;

			if (!draft || draft.mapId !== mapId) {
				return;
			}

			const nodesSnapshot = draft.nodes;
			const edgesSnapshot = draft.edges;
			const snapshotRevision = draft.revision;

			const revision = ++saveRevision.current;
			const snapshotHistoryReplayVersion = historyReplayVersionRef.current;

			setStatus("saving");
			setErrorMessage("");

			const saveOperation = saveQueue.current
				.catch(() => undefined)
				.then(async () => {
					const supabase = createClient();

					const { error: saveError } = await supabase
						.from("mind_maps")
						.update({
							nodes: nodesSnapshot,
							edges: edgesSnapshot,
						})
						.eq("id", mapId)
						.eq("user_id", userId);

					if (saveError) {
						throw saveError;
					}

					const isRewardOperationCurrent = () => {
						const currentDraft = localDraftRef.current;

						return (
							currentDraft?.mapId === mapId &&
							currentDraft.revision === snapshotRevision &&
							revision === saveRevision.current &&
							snapshotHistoryReplayVersion === historyReplayVersionRef.current
						);
					};

					// Do not reward an outdated snapshot or a replayed graph.
					if (!isRewardOperationCurrent()) {
						return;
					}

					const previousGraph = lastSavedGraphRef.current;

					if (previousGraph?.mapId !== mapId) {
						lastSavedGraphRef.current = {
							mapId,
							nodes: nodesSnapshot,
							edges: edgesSnapshot,
						};
						return;
					}

					const activities = getPlantActivities(
						previousGraph.nodes,
						previousGraph.edges,
						nodesSnapshot,
						edgesSnapshot,
					);

					// Advance the baseline after the successful cloud save.
					lastSavedGraphRef.current = {
						mapId,
						nodes: nodesSnapshot,
						edges: edgesSnapshot,
					};

					if (activities.length === 0 || !sessionIdRef.current) {
						return;
					}

					let successfulRewards = 0;
					let successfulRewardRequests = 0;

					for (const activity of activities) {
						// Stop if Undo/Redo or a newer edit invalidated this operation.
						if (!isRewardOperationCurrent()) {
							break;
						}

						const eventKey = [
							sessionIdRef.current,
							snapshotRevision,
							activity.activityType,
							activity.entityKey,
						].join(":");

						try {
							const { data: rewardData, error: rewardError } =
								await supabase.rpc("award_plant_growth", {
									p_map_id: mapId,
									p_event_key: eventKey,
									p_activity_type: activity.activityType,
								});

							// A replay may have happened while the RPC was in progress.
							// Do not continue rewarding or trigger its animation afterward.
							if (!isRewardOperationCurrent()) {
								break;
							}

							if (rewardError) {
								console.error(
									"Plant growth reward could not be recorded:",
									rewardError,
								);
								continue;
							}

							successfulRewardRequests++;

							const rewardResult = rewardData as {
								growth_awarded?: number | string;
							} | null;

							const growthAwarded = Number(rewardResult?.growth_awarded ?? 0);

							if (Number.isFinite(growthAwarded) && growthAwarded > 0) {
								successfulRewards++;
							}
						} catch (rewardError) {
							console.error("Plant growth reward request failed:", rewardError);
						}
					}

					// Only dispatch events if this reward operation is still current.
					if (!isRewardOperationCurrent()) {
						return;
					}

					if (successfulRewardRequests > 0) {
						window.dispatchEvent(new CustomEvent("plant:refresh"));
					}

					if (successfulRewards > 0) {
						window.dispatchEvent(new CustomEvent("plant:watered"));
					}
				});

			saveQueue.current = saveOperation;

			void saveOperation
				.then(() => {
					const currentDraft = localDraftRef.current;

					if (currentDraft && currentDraft.mapId === mapId) {
						const updatedDraft: LocalDraft = {
							...currentDraft,
							syncedRevision: Math.max(
								currentDraft.syncedRevision,
								snapshotRevision,
							),
						};

						localDraftRef.current = updatedDraft;

						try {
							writeLocalDraft(getLocalDraftKey(userId, mapId), updatedDraft);
						} catch (storageError) {
							console.error(
								"Could not update local synchronization status:",
								storageError,
							);
						}
					}

					if (revision === saveRevision.current) {
						setStatus("saved");
						setErrorMessage("");
					}
				})
				.catch((error: unknown) => {
					console.error("Mind map cloud save failed:", error);

					if (revision === saveRevision.current) {
						setStatus("error");
						setErrorMessage(getErrorMessage(error));
					}
				});
		}, 800);

		return () => {
			window.clearTimeout(timer);
		};
	}, [nodes, edges, ready, mapId, userId]);

	const statusLabel = {
		loading: "Loading your map...",
		saving: "Saving to cloud...",
		saved: "Saved to cloud",
		error: "Database save failed",
	}[status];

	return (
		<>
			<div
				title={errorMessage || statusLabel}
				aria-live="polite"
				className={`fixed bottom-3 right-3 z-[60] rounded-full px-3 py-2 text-xs font-medium shadow-sm ${
					status === "error"
						? "bg-[#FCEFF4] text-[#A95F7D]"
						: status === "saved"
							? "bg-[#EAF5EF] text-[#386B50]"
							: "bg-[#F1EAFB] text-[#6F527F]"
				}`}
			>
				{statusLabel}
			</div>

			{!ready && status === "loading" && (
				<div className="mindmap-loading-overlay fixed inset-0 z-[100] flex items-center justify-center px-6">
					<div className="text-center">
						<p className="mindmap-loading-title font-semibold">
							Loading your mind map
						</p>

						<p className="mindmap-loading-muted mt-2 text-sm">
							Connecting to your saved data...
						</p>
					</div>
				</div>
			)}
		</>
	);
}
