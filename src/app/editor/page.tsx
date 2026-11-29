"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";

import ThemeToggle from "@/components/theme/ThemeToggle";
import { Menu, X } from "lucide-react";

import MindMapCanvas from "@/components/mindmap/MindMapCanvas";

import NodeProperties from "@/components/mindmap/NodeProperties";

import MindMapDatabaseSync from "@/components/mindmap/MindMapDatabaseSync";
import UndoRedoControls from "@/components/mindmap/UndoRedoControls";
import MapTree from "@/components/sidebar/MapTree";
import MapBackup from "@/components/mindmap/MapBackup";
import HelpButton from "@/components/help/HelpButton";

import {
	createFlashcard,
	createFlashcardDeck,
	deleteFlashcardDeck,
	getFlashcardDecks,
	getFlashcards,
} from "@/lib/flashcards";
import type {
	FlashcardDeck,
	FlashcardDifficulty,
	FlashcardOption,
	FlashcardType,
} from "@/types/flashcard";

import type { Node } from "@xyflow/react";
import type { MindMapNodeData } from "@/types/mindmap";

import { useMindMapStore } from "@/stores/mindmap-store";

type MobilePanel = "map" | "properties" | null;

type GeneratedFlashcardDraft = {
	id: string;
	source_node_id: string;
	source_map_id: string;
	source_title: string;
	source_description: string;
	type: Exclude<FlashcardType, "custom">;
	difficulty: FlashcardDifficulty;
	front: string;
	back: string;
	options: FlashcardOption[];
	correct_option_id: string | null;
};

const GENERATABLE_CARD_TYPES: {
	value: Exclude<FlashcardType, "custom">;
	label: string;
}[] = [
	{ value: "standard", label: "Standard" },
	{ value: "multiple_choice", label: "Multiple choice" },
	{ value: "fill_blank", label: "Fill in the blanks" },
	{ value: "true_false", label: "True or false" },
	{ value: "definition_term", label: "Definition and term" },
];

function buildFlashcardDraft(
	node: Node<MindMapNodeData>,
	type: Exclude<FlashcardType, "custom">,
	difficulty: FlashcardDifficulty,
	sourceNodes: Node<MindMapNodeData>[],
	mapId: string,
	variation = 0,
): GeneratedFlashcardDraft | null {
	const title = node.data.title.trim();
	const description = node.data.description.trim();

	if (!title || !description) return null;

	let front = description;
	let back = title;
	let options: FlashcardOption[] = [];
	let correctOptionId: string | null = null;

	if (type === "standard") {
		const prompts = [
			description,
			`What is ${title}?`,
			`Explain ${title}.`,
			`Describe the main idea of ${title}.`,
		];
		front = prompts[variation % prompts.length];
		back = variation % prompts.length === 0 ? title : description;
	} else if (type === "definition_term") {
		const prompts = [
			"What term matches this definition?",
			"Identify the term being described.",
			"Which concept does this definition refer to?",
		];
		front = `${prompts[variation % prompts.length]}\\n\\n${description}`;
	} else if (type === "fill_blank") {
		const titleIndex = description.toLowerCase().indexOf(title.toLowerCase());

		front =
			titleIndex >= 0
				? `${description.slice(0, titleIndex)}______${description.slice(titleIndex + title.length)}`
				: `${description}\\n\\nTerm: ______`;
		if (variation % 2 === 1) {
			front = `Complete the missing term:\\n\\n${front}`;
		}
	} else if (type === "true_false") {
		const statements = [
			`True or false: "${description}" describes "${title}".`,
			`True or false: "${title}" is described by the following: ${description}`,
			`Is this statement correct? ${description} (Concept: ${title})`,
		];
		front = statements[variation % statements.length];
		back = "True";
	} else if (type === "multiple_choice") {
		const candidateTitles = Array.from(
			new Set(
				sourceNodes
					.map((sourceNode) => sourceNode.data.title.trim())
					.filter((candidate) => candidate.length > 0),
			),
		);

		if (candidateTitles.length < 2) return null;

		const distractors = candidateTitles.filter(
			(candidate) => candidate.toLowerCase() !== title.toLowerCase(),
		);
		const rotatedDistractors =
			distractors.length > 0
				? distractors.map(
						(_, index) => distractors[(index + variation) % distractors.length],
					)
				: [];
		const optionTitles = [title, ...rotatedDistractors].slice(0, 4);
		if (variation % 2 === 1) {
			optionTitles.reverse();
		}

		options = optionTitles.map((text) => ({
			id: crypto.randomUUID(),
			text,
		}));
		correctOptionId =
			options.find((option) => option.text === title)?.id ?? null;
		front = description;
	}

	return {
		id: crypto.randomUUID(),
		source_node_id: node.id,
		source_map_id: mapId,
		source_title: title,
		source_description: description,
		type,
		difficulty,
		front,
		back,
		options,
		correct_option_id: correctOptionId,
	};
}

export default function EditorPage() {
	const router = useRouter();

	const [mobilePanel, setMobilePanel] = useState<MobilePanel>(null);
	const [desktopLeftOpen, setDesktopLeftOpen] = useState(true);
	const [desktopRightOpen, setDesktopRightOpen] = useState(true);

	const selectedNodeId = useMindMapStore((state) => state.selectedNodeId);

	const [activeMapTitle, setActiveMapTitle] = useState("Loading map...");

	const [activeMapId, setActiveMapId] = useState<string | null>(null);
	const [activeFolderId, setActiveFolderId] = useState<string | null>(null);

	const [flashcardDialogOpen, setFlashcardDialogOpen] = useState(false);
	const [flashcardDecks, setFlashcardDecks] = useState<FlashcardDeck[]>([]);

	const [deckMode, setDeckMode] = useState<"new" | "existing">("new");
	const [selectedDeckId, setSelectedDeckId] = useState("");

	const [generationScope, setGenerationScope] = useState<"selected" | "all">(
		"all",
	);

	const [flashcardLoading, setFlashcardLoading] = useState(false);
	const [flashcardDecksLoading, setFlashcardDecksLoading] = useState(false);

	const [flashcardError, setFlashcardError] = useState("");
	const [flashcardResult, setFlashcardResult] = useState<{
		generatedCount: number;
		skippedCount: number;
		deckTitle: string;
	} | null>(null);

	const [cardCount, setCardCount] = useState(10);
	const [selectedCardTypes, setSelectedCardTypes] = useState<
		Exclude<FlashcardType, "custom">[]
	>(["standard"]);
	const [generationDifficulty, setGenerationDifficulty] =
		useState<FlashcardDifficulty>("medium");
	const [flashcardDrafts, setFlashcardDrafts] = useState<
		GeneratedFlashcardDraft[]
	>([]);
	const [regenerationCounts, setRegenerationCounts] = useState<
		Record<string, number>
	>({});
	const [regeneratingDraftId, setRegeneratingDraftId] = useState<string | null>(
		null,
	);
	const [generationSkippedCount, setGenerationSkippedCount] = useState(0);
	const [previewMode, setPreviewMode] = useState(false);

	const addChild = useMindMapStore((state) => state.addChild);
	const addParent = useMindMapStore((state) => state.addParent);

	async function handleOpenFlashcardDialog() {
		setFlashcardDialogOpen(true);
		setFlashcardError("");
		setFlashcardResult(null);
		setFlashcardDrafts([]);
		setRegenerationCounts({});
		setRegeneratingDraftId(null);
		setGenerationSkippedCount(0);
		setPreviewMode(false);

		const nodes = useMindMapStore.getState().nodes;

		const selectedNodes = nodes.filter((node) => node.selected);

		setGenerationScope(
			selectedNodes.length > 0 ||
				(Boolean(selectedNodeId) &&
					nodes.some((node) => node.id === selectedNodeId))
				? "selected"
				: "all",
		);

		setFlashcardDecksLoading(true);

		try {
			const decks = await getFlashcardDecks();
			setFlashcardDecks(decks);
		} catch (error) {
			setFlashcardError(
				error instanceof Error
					? error.message
					: "Failed to load flashcard decks.",
			);
		} finally {
			setFlashcardDecksLoading(false);
		}
	}

	async function handleGenerateFlashcards() {
		if (!activeMapId) {
			setFlashcardError("No active mind map was found.");
			return;
		}

		if (selectedCardTypes.length === 0) {
			setFlashcardError("Select at least one flashcard type.");
			return;
		}

		if (!Number.isInteger(cardCount) || cardCount < 1 || cardCount > 100) {
			setFlashcardError("Choose a card count between 1 and 100.");
			return;
		}

		const currentNodes = useMindMapStore.getState().nodes;
		const selectedNodes = currentNodes.filter((node) => node.selected);

		const nodesToGenerate =
			generationScope === "selected"
				? selectedNodes.length > 0
					? selectedNodes
					: currentNodes.filter((node) => node.id === selectedNodeId)
				: currentNodes;

		const eligibleNodes = Array.from(
			new Map(
				nodesToGenerate
					.filter(
						(node) =>
							node.data.title.trim().length > 0 &&
							node.data.description.trim().length > 0,
					)
					.map((node) => [node.id, node]),
			).values(),
		);

		if (eligibleNodes.length === 0) {
			setFlashcardError(
				"No eligible nodes found. Nodes need both a title and description.",
			);
			return;
		}

		if (deckMode === "existing" && !selectedDeckId) {
			setFlashcardError("Please select an existing deck.");
			return;
		}

		setFlashcardLoading(true);
		setFlashcardError("");
		setFlashcardResult(null);

		try {
			let existingCards: Awaited<ReturnType<typeof getFlashcards>> = [];

			if (deckMode === "existing") {
				existingCards = await getFlashcards(selectedDeckId);
			}

			const existingSourceNodeIds = new Set(
				existingCards
					.filter((card) => card.source_map_id === activeMapId)
					.map((card) => card.source_node_id)
					.filter((id): id is string => Boolean(id)),
			);

			const newNodes = eligibleNodes.filter(
				(node) => !existingSourceNodeIds.has(node.id),
			);

			const drafts: GeneratedFlashcardDraft[] = [];

			for (const node of newNodes) {
				for (const type of selectedCardTypes) {
					if (drafts.length >= cardCount) break;

					const draft = buildFlashcardDraft(
						node,
						type,
						generationDifficulty,
						eligibleNodes,
						activeMapId,
					);

					if (draft) drafts.push(draft);
				}
				if (drafts.length >= cardCount) break;
			}

			if (drafts.length === 0) {
				throw new Error(
					newNodes.length === 0
						? "All eligible nodes already have cards in this deck for this map."
						: "No cards could be generated. Multiple-choice cards need at least two distinct node titles.",
				);
			}

			setFlashcardDrafts(drafts);
			setRegenerationCounts({});
			setGenerationSkippedCount(eligibleNodes.length - newNodes.length);
			setPreviewMode(true);
		} catch (error) {
			setFlashcardError(
				error instanceof Error
					? error.message
					: "Failed to generate flashcard previews.",
			);
		} finally {
			setFlashcardLoading(false);
		}
	}

	function updateFlashcardDraft(
		draftId: string,
		updates: Partial<Pick<GeneratedFlashcardDraft, "front" | "back">>,
	) {
		setFlashcardDrafts((current) =>
			current.map((draft) =>
				draft.id === draftId ? { ...draft, ...updates } : draft,
			),
		);
	}

	function updateFlashcardDraftOption(
		draftId: string,
		optionId: string,
		text: string,
	) {
		setFlashcardDrafts((current) =>
			current.map((draft) =>
				draft.id === draftId
					? {
							...draft,
							back: draft.correct_option_id === optionId ? text : draft.back,
							options: draft.options.map((option) =>
								option.id === optionId ? { ...option, text } : option,
							),
						}
					: draft,
			),
		);
	}

	function removeFlashcardDraft(draftId: string) {
		setFlashcardDrafts((current) =>
			current.filter((draft) => draft.id !== draftId),
		);
	}

	function regenerateFlashcardDraft(draft: GeneratedFlashcardDraft) {
		if (regeneratingDraftId) return;

		const currentNodes = useMindMapStore.getState().nodes;

		// Regeneration is anchored to the content captured when this draft was
		// first generated. It must never choose another node as its source.
		const sourceNode = currentNodes.find(
			(node) => node.id === draft.source_node_id,
		);

		if (!sourceNode) {
			setFlashcardError(
				"Could not regenerate this card because its original source node no longer exists.",
			);
			return;
		}

		const fixedSourceNode: Node<MindMapNodeData> = {
			...sourceNode,
			data: {
				...sourceNode.data,
				title: draft.source_title,
				description: draft.source_description,
			},
		};

		const nextVariation = (regenerationCounts[draft.id] ?? 0) + 1;
		setRegeneratingDraftId(draft.id);
		setFlashcardError("");

		try {
			const regenerated = buildFlashcardDraft(
				fixedSourceNode,
				draft.type,
				draft.difficulty,
				currentNodes,
				draft.source_map_id,
				nextVariation,
			);

			if (!regenerated) {
				throw new Error(
					draft.type === "multiple_choice"
						? "This card needs at least two distinct node titles to regenerate its answer options."
						: "This source node does not contain enough information to regenerate the card.",
				);
			}

			setFlashcardDrafts((current) =>
				current.map((item) =>
					item.id === draft.id
						? {
								...regenerated,
								id: draft.id,
								source_node_id: draft.source_node_id,
source_map_id: draft.source_map_id,
								source_title: draft.source_title,
								source_description: draft.source_description,
								type: draft.type,
								difficulty: draft.difficulty,
							}
						: item,
				),
			);
			setRegenerationCounts((current) => ({
				...current,
				[draft.id]: nextVariation,
			}));
		} catch (error) {
			setFlashcardError(
				error instanceof Error
					? error.message
					: "Failed to regenerate this flashcard.",
			);
		} finally {
			setRegeneratingDraftId(null);
		}
	}

	async function handleSaveFlashcards() {
		if (!activeMapId || flashcardDrafts.length === 0) {
			setFlashcardError("There are no flashcard previews to save.");
			return;
		}

		if (
			flashcardDrafts.some(
				(draft) =>
					!draft.front.trim() ||
					!draft.back.trim() ||
					(draft.type === "multiple_choice" &&
						(draft.options.length < 2 ||
							draft.options.some((option) => !option.text.trim()) ||
							!draft.correct_option_id ||
							!draft.options.some(
								(option) => option.id === draft.correct_option_id,
							))),
			)
		) {
			setFlashcardError(
				"Every card needs a question and answer. Multiple-choice cards also need valid answer options.",
			);
			return;
		}

		setFlashcardLoading(true);
		setFlashcardError("");

		let createdDeck: FlashcardDeck | null = null;
		let savedCount = 0;

		try {
			let targetDeck: FlashcardDeck;

			if (deckMode === "new") {
				createdDeck = await createFlashcardDeck({
					title: `${activeMapTitle} Flashcards`,
					description: `Generated from the mind map "${activeMapTitle}".`,
					map_id: activeMapId,
					folder_id: activeFolderId,
				});
				targetDeck = createdDeck;
			} else {
				const existingDeck = flashcardDecks.find(
					(deck) => deck.id === selectedDeckId,
				);
				if (!existingDeck) {
					throw new Error("The selected deck could not be found.");
				}
				targetDeck = existingDeck;
			}

			const existingCards = await getFlashcards(targetDeck.id);
			let nextPosition =
				Math.max(-1, ...existingCards.map((card) => card.position ?? -1)) + 1;

			for (const draft of flashcardDrafts) {
				await createFlashcard({
					deck_id: targetDeck.id,
					source_map_id: draft.source_map_id,
					source_node_id: draft.source_node_id,
					type: draft.type,
					difficulty: draft.difficulty,
					front: draft.front.trim(),
					back: draft.back.trim(),
					options: draft.options,
					correct_option_id: draft.correct_option_id,
					position: nextPosition,
				});
				nextPosition += 1;
				savedCount += 1;
			}

			setFlashcardResult({
				generatedCount: savedCount,
				skippedCount: generationSkippedCount,
				deckTitle: targetDeck.title,
			});
			setPreviewMode(false);
			setFlashcardDrafts([]);

			const updatedDecks = await getFlashcardDecks();
			setFlashcardDecks(updatedDecks);
		} catch (error) {
			if (createdDeck && savedCount === 0) {
				try {
					await deleteFlashcardDeck(createdDeck.id);
				} catch (cleanupError) {
					console.error("Flashcard deck cleanup failed:", cleanupError);
				}
			}

			setFlashcardError(
				savedCount > 0
					? `Only ${savedCount} of ${flashcardDrafts.length} cards were saved. ${error instanceof Error ? error.message : "Please try again."}`
					: error instanceof Error
						? error.message
						: "Failed to save flashcards.",
			);
		} finally {
			setFlashcardLoading(false);
		}
	}

	useEffect(() => {
		function handleMapLoaded(event: Event) {
			const customEvent = event as CustomEvent<{
				title?: string;
				mapId?: string;
				folderId?: string | null;
			}>;

			setActiveMapTitle(customEvent.detail?.title || "Untitled Mind Map");

			setActiveMapId(customEvent.detail?.mapId ?? null);
			setActiveFolderId(customEvent.detail?.folderId ?? null);
		}

		window.addEventListener("mindmap:map-loaded", handleMapLoaded);

		return () => {
			window.removeEventListener("mindmap:map-loaded", handleMapLoaded);
		};
	}, []);

	useEffect(() => {
		function handleSidebarShortcuts(event: KeyboardEvent) {
			const modifier =
				event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
			const key = event.key.toLowerCase();
			const target = event.target;

			// Desktop only
			if (!window.matchMedia("(min-width: 768px)").matches) return;
			// Ignore shortcuts while editing text

			if (
				target instanceof HTMLElement &&
				(target.isContentEditable ||
					["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
			) {
				return;
			}

			if (!modifier && !event.altKey && key === "q") {
				event.preventDefault();
				setDesktopLeftOpen((current) => !current);
			}

			if (!modifier && !event.altKey && key === "e") {
				event.preventDefault();
				setDesktopRightOpen((current) => !current);
			}
		}

		window.addEventListener("keydown", handleSidebarShortcuts);

		return () => {
			window.removeEventListener("keydown", handleSidebarShortcuts);
		};
	}, []);

	useEffect(() => {
		const tabletQuery = window.matchMedia(
			"(min-width: 768px) and (max-width: 1023px)",
		);

		const handleTabletChange = (event: MediaQueryListEvent) => {
			if (event.matches) {
				setDesktopLeftOpen(false);
				setDesktopRightOpen(false);
			} else {
				setDesktopLeftOpen(true);
				setDesktopRightOpen(true);
			}
		};

		// Apply the initial layout.
		if (tabletQuery.matches) {
			setDesktopLeftOpen(false);
			setDesktopRightOpen(false);
		}

		tabletQuery.addEventListener("change", handleTabletChange);

		return () => {
			tabletQuery.removeEventListener("change", handleTabletChange);
		};
	}, []);

	return (
		<main className="mindmap-editor h-[100dvh] overflow-hidden bg-[#FAF7FF] text-[#3F3545]">
			<MindMapDatabaseSync />

			{/* DESKTOP */}

			<div className="hidden h-full md:flex">
				{/* LEFT SIDEBAR */}

				{desktopLeftOpen && (
					<aside className="flex w-72 shrink-0 flex-col border-r border-[#E7DDF0] bg-white">
						<div className="flex items-center justify-between gap-2 border-b border-[#E7DDF0] p-4">
							<div>
								<h2
									className="text-lg cursor-pointer font-bold text-[#6F527F]"
									onClick={() => router.push("/dashboard")}
								>
									Riri's Mind Map
								</h2>

								<p className="mt-1 text-xs text-[#887B91]">
									For you review, FIGHTING!
								</p>
							</div>

							<ThemeToggle />
						</div>

						<div className="flex flex-col gap-2 border-b border-[#E7DDF0] p-4">
							<MapBackup />

							<div className="grid grid-cols-2 gap-2">
								<button
									type="button"
									onClick={() => addParent(selectedNodeId ?? undefined)}
									className="rounded-lg border border-[#DCCBE8] bg-[#FAF7FF] px-3 py-2.5 text-sm font-medium text-[#6F527F] hover:bg-[#F1EAFB]"
								>
									+ Parent
								</button>

								<button
									type="button"
									onClick={() => {
										if (selectedNodeId) addChild(selectedNodeId);
									}}
									disabled={!selectedNodeId}
									className="rounded-lg bg-[#9B7EBD] px-3 py-2.5 text-sm font-medium text-white hover:bg-[#6F527F] disabled:cursor-not-allowed disabled:opacity-40"
								>
									+ Child
								</button>
							</div>

							<UndoRedoControls />
						</div>

						<div className="min-h-0 flex-1 overflow-y-auto p-3">
							<div className="mb-4 px-2">
								<p
									className="truncate text-sm font-semibold text-[#6F527F]"
									title={activeMapTitle}
								>
									{activeMapTitle}
								</p>

								<p className="mt-2 text-xs font-semibold uppercase tracking-wide text-[#887B91]">
									Map Outline
								</p>
							</div>

							<MapTree />
						</div>
					</aside>
				)}

				{/* CANVAS */}

				<section className="relative min-w-0 flex-1 bg-[#F8F4FC]">
					{/* DESKTOP SIDEBAR TOGGLES */}

					<div className="absolute right-4 top-4 z-20 flex gap-2">
						<HelpButton />
					</div>

					<MindMapCanvas
						onToggleSidebar={() => setDesktopLeftOpen((current) => !current)}
						onToggleProperties={() =>
							setDesktopRightOpen((current) => !current)
						}
						onGenerateFlashcards={handleOpenFlashcardDialog}
					/>
				</section>

				{/* RIGHT SIDEBAR */}

				{desktopRightOpen && <NodeProperties />}
			</div>

			{/* MOBILE */}

			<div className="flex h-full flex-col md:hidden">
				{/* MOBILE HEADER */}

				<header className="flex h-14 shrink-0 items-center justify-between border-b border-[#E7DDF0] bg-white px-3">
					<button
						type="button"
						onClick={() => {
							setMobilePanel("map");
						}}
						className="rounded-lg p-2 text-[#6F527F] hover:bg-[#F1EAFB]"
						aria-label="Open map"
					>
						<Menu size={21} />
					</button>

					<h1
						className="text-sm font-semibold text-[#6F527F]"
						onClick={() => router.push("/dashboard")}
					>
						Riri's Mind Map
					</h1>

					<div className="flex items-center gap-1">
						<HelpButton />
					</div>
				</header>

				{/* MOBILE CANVAS */}

				<section className="min-h-0 flex-1 bg-[#F8F4FC]">
					<MindMapCanvas
						onToggleSidebar={() =>
							setMobilePanel((current) => (current === "map" ? null : "map"))
						}
						onToggleProperties={() =>
							setMobilePanel((current) =>
								current === "properties" ? null : "properties",
							)
						}
						onGenerateFlashcards={handleOpenFlashcardDialog}
					/>
				</section>
			</div>

			{/* MOBILE MAP DRAWER */}

			{mobilePanel === "map" && (
				<div className="fixed inset-0 z-50 md:hidden">
					{/* BACKDROP */}
					<button
						type="button"
						aria-label="Close map"
						onClick={() => {
							setMobilePanel(null);
						}}
						className="absolute inset-0 bg-[#3F3545]/20"
					/>

					{/* PANEL */}

					<aside className="absolute inset-y-0 left-0 flex w-[88%] max-w-sm flex-col bg-white shadow-xl">
						<div className="flex items-center justify-between items-center border-b border-[#E7DDF0] px-5 py-4">
							<div className="min-w-0 flex-1">
								<p
									className="truncate text-sm font-semibold text-[#6F527F]"
									title={activeMapTitle}
								>
									{activeMapTitle}
								</p>

								<h2 className="mt-1 text-xs font-semibold uppercase tracking-wide text-[#887B91]">
									Map Outline
								</h2>
							</div>
							<div className="flex gap-1">
								<ThemeToggle />
								<button
									type="button"
									onClick={() => {
										setMobilePanel(null);
									}}
									className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E7DDF0] bg-[#FAF7FF] text-[#6F527F] transition hover:bg-[#F1EAFB] dark:border-[#51405F] dark:bg-[#30283C] dark:text-[#E8D9F5] dark:hover:bg-[#40334E]"
									aria-label="Close map"
								>
									<X size={18} />
								</button>
							</div>
						</div>

						<div className="flex flex-col gap-2 border-b border-[#E7DDF0] p-4">
							<MapBackup />

							<div className="grid grid-cols-2 gap-2">
								<button
									type="button"
									onClick={() => {
										addParent(selectedNodeId ?? undefined);
										setMobilePanel(null);
									}}
									className="rounded-lg border border-[#DCCBE8] bg-[#FAF7FF] px-3 py-2.5 text-sm font-medium text-[#6F527F] hover:bg-[#F1EAFB]"
								>
									+ Parent
								</button>

								<button
									type="button"
									onClick={() => {
										if (selectedNodeId) {
											addChild(selectedNodeId);
										}
									}}
									disabled={!selectedNodeId}
									className="rounded-lg bg-[#9B7EBD] px-3 py-2.5 text-sm font-medium text-white hover:bg-[#6F527F] disabled:opacity-40"
								>
									+ Child
								</button>
							</div>
							<UndoRedoControls />
						</div>

						<div className="min-h-0 flex-1 overflow-y-auto p-3">
							<MapTree />
						</div>
					</aside>
				</div>
			)}
			{/* ========================= */}
			{/* MOBILE PROPERTIES */}
			{/* ========================= */}
			{mobilePanel === "properties" && (
				<div className="fixed inset-0 z-50 md:hidden">
					<button
						type="button"
						aria-label="Close properties"
						onClick={() => {
							setMobilePanel(null);
						}}
						className="absolute inset-0 bg-[#3F3545]/20"
					/>

					<aside className="absolute inset-y-0 right-0 w-[92%] max-w-sm bg-white shadow-xl">
						<div className="flex items-center justify-between border-b border-[#E7DDF0] px-5 py-4">
							<h2 className="font-semibold text-[#6F527F]">Properties</h2>

							<button
								type="button"
								onClick={() => {
									setMobilePanel(null);
								}}
								className="rounded-lg p-2 text-[#887B91] hover:bg-[#F1EAFB]"
								aria-label="Close properties"
							>
								<X size={18} />
							</button>
						</div>

						<div className="h-[calc(100%-73px)] overflow-y-auto">
							<NodeProperties />
						</div>
					</aside>
				</div>
			)}
			{flashcardDialogOpen && (
				<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-3 sm:p-4">
					<div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E7DDF0] bg-white shadow-xl dark:border-[#51405F] dark:bg-[#241E2D]">
						<div className="flex shrink-0 items-center justify-between border-b border-[#E7DDF0] px-5 py-4 dark:border-[#51405F]">
							<div>
								<h2 className="text-lg font-bold text-[#6F527F] dark:text-[#E8D9F5]">
									{flashcardResult
										? "Flashcards saved"
										: previewMode
											? "Review generated cards"
											: "Generate Flashcards"}
								</h2>
								<p className="mt-1 text-xs text-[#887B91] dark:text-[#B9A9C8]">
									From {activeMapTitle}
								</p>
							</div>
							<button
								type="button"
								onClick={() => setFlashcardDialogOpen(false)}
								disabled={flashcardLoading}
								className="rounded-lg p-2 text-[#887B91] hover:bg-[#F1EAFB] disabled:opacity-40 dark:hover:bg-[#40334E]"
								aria-label="Close flashcard dialog"
							>
								<X size={18} />
							</button>
						</div>

						<div className="min-h-0 flex-1 overflow-y-auto p-5">
							{!flashcardResult && !previewMode && (
								<>
									<div className="mb-5">
										<p className="mb-2 text-sm font-semibold text-[#6F527F] dark:text-[#E8D9F5]">
											Generate from
										</p>
										<div className="grid gap-2 sm:grid-cols-2">
											{(
												[
													["all", "All eligible nodes"],
													["selected", "Selected nodes"],
												] as const
											).map(([value, label]) => (
												<label
													key={value}
													className="flex cursor-pointer items-center gap-3 rounded-lg border border-[#E7DDF0] p-3 text-sm dark:border-[#51405F] dark:text-[#E8D9F5]"
												>
													<input
														type="radio"
														name="generationScope"
														checked={generationScope === value}
														onChange={() => setGenerationScope(value)}
														className="accent-[#9B7EBD]"
													/>
													{label}
												</label>
											))}
										</div>
										<p className="mt-2 text-xs text-[#887B91] dark:text-[#B9A9C8]">
											Only nodes with both a title and description are included.
										</p>
									</div>

									<div className="mb-5 grid gap-4 sm:grid-cols-2">
										<label className="block">
											<span className="mb-2 block text-sm font-semibold text-[#6F527F] dark:text-[#E8D9F5]">
												Number of cards
											</span>
											<input
												type="number"
												min={1}
												max={100}
												value={cardCount}
												onChange={(event) =>
													setCardCount(Number(event.target.value))
												}
												className="w-full rounded-lg border border-[#DCCBE8] bg-white px-3 py-2.5 text-sm text-[#3F3545] outline-none focus:border-[#9B7EBD] dark:border-[#51405F] dark:bg-[#30283C] dark:text-[#E8D9F5]"
											/>
										</label>
										<label className="block">
											<span className="mb-2 block text-sm font-semibold text-[#6F527F] dark:text-[#E8D9F5]">
												Difficulty
											</span>
											<select
												value={generationDifficulty}
												onChange={(event) =>
													setGenerationDifficulty(
														event.target.value as FlashcardDifficulty,
													)
												}
												className="w-full rounded-lg border border-[#DCCBE8] bg-white px-3 py-2.5 text-sm text-[#3F3545] outline-none focus:border-[#9B7EBD] dark:border-[#51405F] dark:bg-[#30283C] dark:text-[#E8D9F5]"
											>
												<option value="easy">Easy</option>
												<option value="medium">Medium</option>
												<option value="hard">Hard</option>
											</select>
										</label>
									</div>

									<div className="mb-5">
										<p className="mb-2 text-sm font-semibold text-[#6F527F] dark:text-[#E8D9F5]">
											Flashcard types
										</p>
										<div className="grid gap-2 sm:grid-cols-2">
											{GENERATABLE_CARD_TYPES.map((cardType) => (
												<label
													key={cardType.value}
													className="flex cursor-pointer items-center gap-3 rounded-lg border border-[#E7DDF0] p-3 text-sm dark:border-[#51405F] dark:text-[#E8D9F5]"
												>
													<input
														type="checkbox"
														checked={selectedCardTypes.includes(cardType.value)}
														onChange={(event) => {
															setSelectedCardTypes((current) =>
																event.target.checked
																	? [...current, cardType.value]
																	: current.filter(
																			(type) => type !== cardType.value,
																		),
															);
														}}
														className="accent-[#9B7EBD]"
													/>
													{cardType.label}
												</label>
											))}
										</div>
									</div>

									<div className="mb-5">
										<p className="mb-2 text-sm font-semibold text-[#6F527F] dark:text-[#E8D9F5]">
											Save flashcards to
										</p>
										<div className="space-y-2">
											<label className="flex cursor-pointer items-center gap-3 rounded-lg border border-[#E7DDF0] p-3 text-sm dark:border-[#51405F] dark:text-[#E8D9F5]">
												<input
													type="radio"
													name="deckMode"
													checked={deckMode === "new"}
													onChange={() => setDeckMode("new")}
													className="accent-[#9B7EBD]"
												/>
												Create a new deck
											</label>
											<label className="flex cursor-pointer items-center gap-3 rounded-lg border border-[#E7DDF0] p-3 text-sm dark:border-[#51405F] dark:text-[#E8D9F5]">
												<input
													type="radio"
													name="deckMode"
													checked={deckMode === "existing"}
													onChange={() => setDeckMode("existing")}
													className="accent-[#9B7EBD]"
												/>
												Add to an existing deck
											</label>
										</div>
										{deckMode === "existing" && (
											<div className="mt-3">
												{flashcardDecksLoading ? (
													<p className="text-sm text-[#887B91]">
														Loading decks...
													</p>
												) : flashcardDecks.length === 0 ? (
													<p className="text-sm text-[#887B91]">
														No existing decks found. Create a new deck instead.
													</p>
												) : (
													<select
														value={selectedDeckId}
														onChange={(event) =>
															setSelectedDeckId(event.target.value)
														}
														className="w-full rounded-lg border border-[#DCCBE8] bg-white px-3 py-2.5 text-sm text-[#3F3545] outline-none focus:border-[#9B7EBD] dark:border-[#51405F] dark:bg-[#30283C] dark:text-[#E8D9F5]"
													>
														<option value="">Select a deck</option>
														{flashcardDecks.map((deck) => (
															<option key={deck.id} value={deck.id}>
																{deck.title}
															</option>
														))}
													</select>
												)}
											</div>
										)}
									</div>

									<p className="rounded-lg bg-[#FAF7FF] p-3 text-xs text-[#887B91] dark:bg-[#30283C] dark:text-[#B9A9C8]">
										Generation uses rule-based templates and the text already in
										your mind-map nodes; it does not call an AI service. Review
										every draft before saving. Multiple-choice distractors are
										taken from other node titles.
									</p>
								</>
							)}

							{previewMode && !flashcardResult && (
								<div className="space-y-4">
									<div className="flex flex-wrap items-center justify-between gap-2">
										<div>
											<p className="text-sm font-semibold text-[#6F527F] dark:text-[#E8D9F5]">
												{flashcardDrafts.length} draft cards (requested{" "}
												{cardCount})
											</p>
											<p className="text-xs text-[#887B91] dark:text-[#B9A9C8]">
												{generationSkippedCount} previously generated source
												nodes skipped
											</p>
										</div>
										<button
											type="button"
											onClick={() => {
												setPreviewMode(false);
												setFlashcardDrafts([]);
												setRegenerationCounts({});
												setFlashcardError("");
											}}
											className="text-sm font-medium text-[#6F527F] hover:underline dark:text-[#E8D9F5]"
										>
											Change settings
										</button>
									</div>

									{flashcardDrafts.map((draft, index) => (
										<div
											key={draft.id}
											className="rounded-xl border border-[#E7DDF0] p-4 dark:border-[#51405F]"
										>
											<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
												<div className="flex flex-wrap items-center gap-2">
													<span className="text-xs font-semibold text-[#6F527F] dark:text-[#E8D9F5]">
														Card {index + 1}
													</span>
													<span className="rounded-full bg-[#F1EAFB] px-2 py-1 text-[11px] text-[#6F527F] dark:bg-[#40334E] dark:text-[#E8D9F5]">
														{draft.type.replaceAll("_", " ")}
													</span>
													<span className="text-[11px] text-[#887B91] dark:text-[#B9A9C8]">
														{draft.difficulty}
													</span>
												</div>
												<div className="flex items-center gap-3">
													<button
														type="button"
														onClick={() => regenerateFlashcardDraft(draft)}
														disabled={
															regeneratingDraftId !== null || flashcardLoading
														}
														className="text-xs font-medium text-[#6F527F] hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#D8C4EC]"
													>
														{regeneratingDraftId === draft.id
															? "Regenerating..."
															: "Regenerate"}
													</button>
													<button
														type="button"
														onClick={() => removeFlashcardDraft(draft.id)}
														disabled={regeneratingDraftId === draft.id}
														className="text-xs font-medium text-red-600 hover:underline disabled:opacity-50 dark:text-red-300"
													>
														Delete
													</button>
												</div>
											</div>
											<label className="mb-3 block">
												<span className="mb-1 block text-xs font-medium text-[#887B91] dark:text-[#B9A9C8]">
													Question / front
												</span>
												<textarea
													value={draft.front}
													onChange={(event) =>
														updateFlashcardDraft(draft.id, {
															front: event.target.value,
														})
													}
													rows={3}
													className="w-full resize-y rounded-lg border border-[#DCCBE8] bg-white px-3 py-2 text-sm text-[#3F3545] outline-none focus:border-[#9B7EBD] dark:border-[#51405F] dark:bg-[#30283C] dark:text-[#E8D9F5]"
												/>
											</label>
											{draft.type === "multiple_choice" && (
												<div className="mb-3">
													<p className="mb-2 text-xs font-medium text-[#887B91] dark:text-[#B9A9C8]">
														Answer options (the correct answer is selected)
													</p>
													<div className="space-y-2">
														{draft.options.map((option) => (
															<label
																key={option.id}
																className="flex items-center gap-2"
															>
																<span className="w-14 shrink-0 text-[11px] text-[#887B91] dark:text-[#B9A9C8]">
																	{option.id === draft.correct_option_id
																		? "Correct"
																		: "Option"}
																</span>
																<input
																	type="text"
																	value={option.text}
																	onChange={(event) =>
																		updateFlashcardDraftOption(
																			draft.id,
																			option.id,
																			event.target.value,
																		)
																	}
																	className="min-w-0 flex-1 rounded-lg border border-[#DCCBE8] bg-white px-3 py-2 text-sm text-[#3F3545] outline-none focus:border-[#9B7EBD] dark:border-[#51405F] dark:bg-[#30283C] dark:text-[#E8D9F5]"
																/>
															</label>
														))}
													</div>
												</div>
											)}
											<label className="block">
												<span className="mb-1 block text-xs font-medium text-[#887B91] dark:text-[#B9A9C8]">
													Answer / back
												</span>
												<textarea
													value={draft.back}
													onChange={(event) =>
														updateFlashcardDraft(draft.id, {
															back: event.target.value,
														})
													}
													rows={2}
													className="w-full resize-y rounded-lg border border-[#DCCBE8] bg-white px-3 py-2 text-sm text-[#3F3545] outline-none focus:border-[#9B7EBD] dark:border-[#51405F] dark:bg-[#30283C] dark:text-[#E8D9F5]"
												/>
											</label>
										</div>
									))}
									{flashcardDrafts.length === 0 && (
										<p className="rounded-lg border border-dashed border-[#DCCBE8] p-6 text-center text-sm text-[#887B91] dark:border-[#51405F] dark:text-[#B9A9C8]">
											All draft cards have been removed. Go back to settings to
											generate another set.
										</p>
									)}
								</div>
							)}

							{flashcardResult && (
								<div className="rounded-xl border border-[#DCCBE8] bg-[#FAF7FF] p-4 dark:border-[#51405F] dark:bg-[#30283C]">
									<h3 className="font-semibold text-[#6F527F] dark:text-[#E8D9F5]">
										Generation complete
									</h3>
									<p className="mt-1 text-sm text-[#887B91] dark:text-[#B9A9C8]">
										{flashcardResult.deckTitle}
									</p>
									<div className="mt-4 grid grid-cols-2 gap-3">
										<div className="rounded-lg bg-white p-3 dark:bg-[#241E2D]">
											<p className="text-2xl font-bold text-[#6F527F] dark:text-[#E8D9F5]">
												{flashcardResult.generatedCount}
											</p>
											<p className="text-xs text-[#887B91]">Cards saved</p>
										</div>
										<div className="rounded-lg bg-white p-3 dark:bg-[#241E2D]">
											<p className="text-2xl font-bold text-[#6F527F] dark:text-[#E8D9F5]">
												{flashcardResult.skippedCount}
											</p>
											<p className="text-xs text-[#887B91]">
												Existing source nodes skipped
											</p>
										</div>
									</div>
								</div>
							)}
						</div>

						{flashcardError && (
							<div className="mx-5 mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
								{flashcardError}
							</div>
						)}

						<div className="flex shrink-0 justify-end gap-2 border-t border-[#E7DDF0] px-5 py-4 dark:border-[#51405F]">
							<button
								type="button"
								onClick={() => {
									setFlashcardDialogOpen(false);
									setFlashcardError("");
									setFlashcardResult(null);
									setFlashcardDrafts([]);
									setRegenerationCounts({});
									setPreviewMode(false);
								}}
								disabled={flashcardLoading}
								className="rounded-lg border border-[#DCCBE8] px-4 py-2 text-sm font-medium text-[#6F527F] hover:bg-[#F1EAFB] disabled:opacity-40 dark:border-[#51405F] dark:text-[#E8D9F5] dark:hover:bg-[#40334E]"
							>
								{flashcardResult ? "Close" : "Cancel"}
							</button>

							{!flashcardResult && !previewMode && (
								<button
									type="button"
									onClick={handleGenerateFlashcards}
									disabled={
										flashcardLoading ||
										flashcardDecksLoading ||
										!activeMapId ||
										(deckMode === "existing" &&
											(!selectedDeckId || flashcardDecks.length === 0))
									}
									className="rounded-lg bg-[#9B7EBD] px-4 py-2 text-sm font-semibold text-white hover:bg-[#6F527F] disabled:cursor-not-allowed disabled:opacity-50"
								>
									{flashcardLoading ? "Preparing..." : "Generate preview"}
								</button>
							)}

							{previewMode && (
								<button
									type="button"
									onClick={handleSaveFlashcards}
									disabled={flashcardLoading || flashcardDrafts.length === 0}
									className="rounded-lg bg-[#9B7EBD] px-4 py-2 text-sm font-semibold text-white hover:bg-[#6F527F] disabled:cursor-not-allowed disabled:opacity-50"
								>
									{flashcardLoading
										? "Saving..."
										: `Save ${flashcardDrafts.length} cards`}
								</button>
							)}
						</div>
					</div>
				</div>
			)}
		</main>
	);
}
