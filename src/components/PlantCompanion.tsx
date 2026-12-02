"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Settings2, Sprout } from "lucide-react";

import { getOrCreatePlant, type PlantSnapshot } from "@/lib/plant";

function PlantSprite({
	src,
	frames,
	columns,
	duration,
	loop,
	onComplete,
}: {
	src: string;
	frames: number;
	columns: number;
	duration: number;
	loop: boolean;
	onComplete?: () => void;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = canvasRef.current;
		const context = canvas?.getContext("2d");

		if (!canvas || !context) return;

		const image = new Image();
		image.src = src;

		let frame = 0;
		let lastFrameAt = 0;
		let animationFrame = 0;
		let completed = false;
		let cancelled = false;

		const draw = (timestamp: number) => {
			if (cancelled) return;

			if (!image.complete || image.naturalWidth === 0) {
				animationFrame = requestAnimationFrame(draw);
				return;
			}

			if (!lastFrameAt || timestamp - lastFrameAt >= duration) {
				const frameX = (frame % columns) * 256;
				const frameY = Math.floor(frame / columns) * 256;

				context.clearRect(0, 0, 256, 256);
				context.drawImage(image, frameX, frameY, 256, 256, 0, 0, 256, 256);

				lastFrameAt = timestamp;

				if (frame < frames - 1) {
					frame++;
				} else if (loop) {
					frame = 0;
				} else if (!completed) {
					completed = true;
					onComplete?.();
				}
			}

			if (!completed || loop) {
				animationFrame = requestAnimationFrame(draw);
			}
		};

		image.onload = () => {
			if (!cancelled) {
				animationFrame = requestAnimationFrame(draw);
			}
		};

		if (image.complete && image.naturalWidth > 0) {
			animationFrame = requestAnimationFrame(draw);
		}

		return () => {
			cancelled = true;
			cancelAnimationFrame(animationFrame);
			image.onload = null;
		};
	}, [src, frames, columns, duration, loop, onComplete]);

	return (
		<canvas
			ref={canvasRef}
			width={256}
			height={256}
			role="img"
			aria-label="Your study plant"
			className="h-44 w-44"
			style={{ imageRendering: "pixelated" }}
		/>
	);
}

export default function PlantCompanion() {
	const [plant, setPlant] = useState<PlantSnapshot | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");

	const [visible, setVisible] = useState(true);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [wateringAnimation, setWateringAnimation] = useState(true);
	const [showWateringEffect, setShowWateringEffect] = useState(false);
	const [wateringAnimationKey, setWateringAnimationKey] = useState(0);

	const [transitionFrom, setTransitionFrom] = useState<number | null>(null);
	const [showTransition, setShowTransition] = useState(false);

	const wateringTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const refreshPlant = useCallback(async () => {
		try {
			const nextPlant = await getOrCreatePlant();
			const userId = nextPlant.user_id;

			const visibilityKey = `plant-companion-visible:${userId}`;
			const animationKey = `plant-watering-animation:${userId}`;
			const stageKey = `plant-last-stage:${userId}`;

			const savedVisibility = window.localStorage.getItem(visibilityKey);
			const savedAnimation = window.localStorage.getItem(animationKey);

			setVisible(savedVisibility !== "false");
			setWateringAnimation(savedAnimation !== "false");

			const previousStage = Number(window.localStorage.getItem(stageKey));

			if (
				Number.isInteger(previousStage) &&
				previousStage >= 1 &&
				previousStage <= 10 &&
				nextPlant.stage === previousStage + 1
			) {
				setTransitionFrom(previousStage);
				setShowTransition(true);
			} else {
				setShowTransition(false);
				setTransitionFrom(null);
			}

			window.localStorage.setItem(stageKey, String(nextPlant.stage));

			setPlant(nextPlant);
			setError("");
		} catch (err) {
			console.error("Unable to load plant companion:", err);
			setError("Plant unavailable");
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refreshPlant();

		const interval = window.setInterval(() => {
			void refreshPlant();
		}, 60_000);

		const handleFocus = () => void refreshPlant();
		const handlePlantRefresh = () => void refreshPlant();

		const handlePlantWatered = () => {
			void refreshPlant();

			if (!wateringAnimation) return;

			setWateringAnimationKey((value) => value + 1);
			setShowWateringEffect(true);

			if (wateringTimeoutRef.current) {
				clearTimeout(wateringTimeoutRef.current);
			}

			wateringTimeoutRef.current = setTimeout(() => {
				setShowWateringEffect(false);
			}, 2200);
		};

		window.addEventListener("focus", handleFocus);
		window.addEventListener("plant:refresh", handlePlantRefresh);
		window.addEventListener("plant:watered", handlePlantWatered);

		return () => {
			window.clearInterval(interval);
			window.removeEventListener("focus", handleFocus);
			window.removeEventListener("plant:refresh", handlePlantRefresh);
			window.removeEventListener("plant:watered", handlePlantWatered);

			if (wateringTimeoutRef.current) {
				clearTimeout(wateringTimeoutRef.current);
			}
		};
	}, [refreshPlant, wateringAnimation]);

	const handleTransitionComplete = useCallback(() => {
		setShowTransition(false);
		setTransitionFrom(null);
	}, []);

	function toggleVisibility() {
		if (!plant) return;

		const next = !visible;
		setVisible(next);

		window.localStorage.setItem(
			`plant-companion-visible:${plant.user_id}`,
			String(next),
		);
	}

	function toggleWateringAnimation() {
		if (!plant) return;

		const next = !wateringAnimation;
		setWateringAnimation(next);

		window.localStorage.setItem(
			`plant-watering-animation:${plant.user_id}`,
			String(next),
		);

		if (!next) {
			setShowWateringEffect(false);
		}
	}

	const stage = plant?.stage ?? 1;
	const spriteStage = Math.min(stage, 11);
	const wet = plant?.is_wet ?? false;
	const glowActive = plant?.effective_glow_active ?? false;

	const spriteState = stage >= 11 && !glowActive ? "dry" : wet ? "wet" : "dry";

	const transitionIsValid =
		transitionFrom !== null &&
		transitionFrom >= 1 &&
		transitionFrom <= 10 &&
		stage <= 11 &&
		stage === transitionFrom + 1;

	const transitionSrc = transitionIsValid
		? `/plant-animations/transition/${spriteState}/stage${String(transitionFrom).padStart(2, "0")}_to_${String(spriteStage).padStart(2, "0")}.png`
		: "";

	const idleSrc = `/plant-animations/idle/${spriteState}/stage${String(spriteStage).padStart(2, "0")}.png`;

	const useTransition = showTransition && transitionIsValid;

	if (loading) return null;

	return (
		<section className="border-t border-[#E7DDF0] px-5 py-5 dark:border-[#51405F]">
			{!visible ? (
				<button
					type="button"
					onClick={toggleVisibility}
					className="flex w-full items-center justify-between rounded-lg border border-[#E7DDF0] bg-white text-sm transition hover:bg-[#F8F2FC] dark:border-[#51405F] dark:bg-[#30283C] dark:hover:bg-[#40334E]"
				>
					<span className="flex items-center gap-2 font-medium text-[#795F9B] dark:text-[#E8D9F5]">
						<Sprout size={17} />
						Show study buddy
					</span>
					<Eye size={16} className="text-[#887B91]" />
				</button>
			) : (
				<div className="overflow-hidden rounded-xl border border-[#E7DDF0] bg-white dark:border-[#51405F] dark:bg-[#30283C]">
					<div className="flex items-center justify-between border-b border-[#F0E9F4] px-3 py-3 dark:border-[#51405F]">
						<div className="flex items-center gap-2">
							<Sprout size={17} className="text-[#7D9A75]" />
							<h3 className="text-sm font-semibold text-[#795F9B] dark:text-[#E8D9F5]">
								Study buddy
							</h3>
						</div>

						<div className="flex items-center gap-1">
							<button
								type="button"
								onClick={() => setSettingsOpen((value) => !value)}
								title="Plant settings"
								aria-label="Plant settings"
								className="rounded-md p-1.5 text-[#887B91] transition hover:bg-[#F8F2FC] dark:hover:bg-[#40334E]"
							>
								<Settings2 size={16} />
							</button>

							<button
								type="button"
								onClick={toggleVisibility}
								title="Hide study buddy"
								aria-label="Hide study buddy"
								className="rounded-md p-1.5 text-[#887B91] transition hover:bg-[#F8F2FC] dark:hover:bg-[#40334E]"
							>
								<EyeOff size={16} />
							</button>
						</div>
					</div>

					<div className="relative flex flex-col items-center px-3 pb-3 pt-2">
						{plant && (
							<PlantSprite
								src={useTransition ? transitionSrc : idleSrc}
								frames={useTransition ? 8 : spriteStage <= 4 ? 1 : 8}
								columns={useTransition || spriteStage >= 5 ? 4 : 1}
								duration={useTransition ? 100 : 125}
								loop={!useTransition}
								onComplete={handleTransitionComplete}
							/>
						)}

						{showWateringEffect && wateringAnimation && (
							<div
								key={wateringAnimationKey}
								className="pointer-events-none absolute left-17 top-12 z-10"
								aria-label="Watering plant"
							>
								<img
									src="/plant-animations/watering-can.gif"
									alt=""
									className="h-20 w-20 object-contain"
								/>
							</div>
						)}

						<div className="flex w-full items-center justify-between px-1">
							<span className="text-xs font-semibold text-[#795F9B] dark:text-[#E8D9F5]">
								Stage {stage}
							</span>

							<span
								className={`text-[11px] font-medium ${
									wet ? "text-[#568C91]" : "text-[#A27D4E]"
								}`}
							>
								{wet ? "Watered" : "Dry"}
							</span>
						</div>

						<div className="mt-2 flex w-full items-center justify-between text-[11px] text-[#887B91] dark:text-[#C0B2CA]">
							<span>Growth</span>
							<span>
								{plant?.growth_points.toFixed(2)} /{" "}
								{plant?.next_stage_requirement.toFixed(2)}
							</span>
						</div>

						<div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#EDE4F3] dark:bg-[#51405F]">
							<div
								className="h-full rounded-full bg-gradient-to-r from-[#A8C49A] to-[#7FAD83] transition-all duration-500"
								style={{
									width: `${plant?.stage_progress ?? 0}%`,
								}}
							/>
						</div>

						{plant && plant.pending_growth_bonus > 0 && (
							<p className="mt-2 w-full text-[11px] text-[#A27D4E]">
								Next stage requirement includes a +30 drought penalty.
							</p>
						)}

						{stage >= 11 && (
							<div className="mt-3 w-full">
								<div className="flex items-center justify-between text-[11px]">
									<span className="font-medium text-[#795F9B] dark:text-[#E8D9F5]">
										Plant glow
									</span>
									<span
										className={glowActive ? "text-[#568C91]" : "text-[#A27D4E]"}
									>
										{glowActive ? "Active" : "Recovering"}
									</span>
								</div>

								{!glowActive && (
									<>
										<div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#EDE4F3] dark:bg-[#51405F]">
											<div
												className="h-full rounded-full bg-gradient-to-r from-[#A8C49A] to-[#7FAD83] transition-all duration-500"
												style={{
													width: `${plant?.recovery_progress ?? 0}%`,
												}}
											/>
										</div>
										<p className="mt-1 text-[10px] text-[#887B91] dark:text-[#C0B2CA]">
											{plant?.recovery_points.toFixed(2)} /{" "}
											{plant?.recovery_requirement} recovery points
										</p>
									</>
								)}
							</div>
						)}

						{error && <p className="mt-2 text-xs text-[#A95F7D]">{error}</p>}
					</div>

					{settingsOpen && (
						<div className="border-t border-[#F0E9F4] p-3 dark:border-[#51405F]">
							<p className="mb-2 text-xs font-semibold text-[#795F9B] dark:text-[#E8D9F5]">
								Companion settings
							</p>

							<button
								type="button"
								onClick={toggleWateringAnimation}
								className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-xs text-[#887B91] transition hover:bg-[#F8F2FC] dark:text-[#C0B2CA] dark:hover:bg-[#40334E]"
							>
								<span>Watering animation</span>
								<span className="font-semibold">
									{wateringAnimation ? "On" : "Off"}
								</span>
							</button>

							<button
								type="button"
								onClick={toggleVisibility}
								className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-[#887B91] transition hover:bg-[#F8F2FC] dark:text-[#C0B2CA] dark:hover:bg-[#40334E]"
							>
								<EyeOff size={14} />
								Hide study buddy
							</button>
						</div>
					)}
				</div>
			)}
		</section>
	);
}
