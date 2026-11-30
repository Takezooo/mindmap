"use client";

import { useCallback, useEffect, useState } from "react";
import { Droplets, Sprout } from "lucide-react";
import { getOrCreatePlant, type PlantSnapshot } from "@/lib/plant";

type SpriteProps = {
	src: string;
	frames: number;
	columns: number;
	duration: number;
	loop: boolean;
	onComplete?: () => void;
};

function PlantSprite({
	src,
	frames,
	columns,
	duration,
	loop,
	onComplete,
}: SpriteProps) {
	useEffect(() => {
		const canvas = document.getElementById(
			"dashboard-plant-canvas",
		) as HTMLCanvasElement | null;
		if (!canvas) return;

		const context = canvas.getContext("2d");
		if (!context) return;

		const image = new Image();
		image.src = src;
		let frame = 0;
		let lastFrameAt = 0;
		let animationFrame = 0;
		let completed = false;

		const draw = (timestamp: number) => {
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
					frame += 1;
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
			animationFrame = requestAnimationFrame(draw);
		};

		if (image.complete && image.naturalWidth > 0) {
			animationFrame = requestAnimationFrame(draw);
		}

		return () => {
			cancelAnimationFrame(animationFrame);
			image.onload = null;
		};
	}, [src, frames, columns, duration, loop, onComplete]);

	return (
		<canvas
			id="dashboard-plant-canvas"
			width={256}
			height={256}
			role="img"
			aria-label="Your growing study plant"
			className="h-32 w-32 sm:h-52 sm:w-52"
			style={{ imageRendering: "pixelated" }}
		/>
	);
}

export default function PlantWidget() {
	const [plant, setPlant] = useState<PlantSnapshot | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [transitionFrom, setTransitionFrom] = useState<number | null>(null);
	const [showTransition, setShowTransition] = useState(false);

	const refreshPlant = useCallback(async () => {
		try {
			const nextPlant = await getOrCreatePlant();
			const stageStorageKey = `plant-last-stage:${nextPlant.user_id}`;
			const previousStage = Number(
				window.localStorage.getItem(stageStorageKey),
			);

			if (
				Number.isInteger(previousStage) &&
				previousStage >= 1 &&
				previousStage < nextPlant.stage &&
				nextPlant.stage === previousStage + 1
			) {
				setTransitionFrom(previousStage);
				setShowTransition(true);
			}

			window.localStorage.setItem(stageStorageKey, String(nextPlant.stage));
			setPlant(nextPlant);
			setError("");
		} catch (err) {
			console.error("Unable to load plant:", err);
			setError("Your plant could not be loaded.");
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refreshPlant();
		const interval = window.setInterval(() => void refreshPlant(), 60_000);
		const onFocus = () => void refreshPlant();
		window.addEventListener("focus", onFocus);
		return () => {
			window.clearInterval(interval);
			window.removeEventListener("focus", onFocus);
		};
	}, [refreshPlant]);

	const stage = plant?.stage ?? 1;
	const state = plant?.is_wet ? "wet" : "dry";
	const transitionSrc =
		transitionFrom !== null
			? `/plant-animations/transition/${state}/stage${String(transitionFrom).padStart(2, "0")}_to_${String(stage).padStart(2, "0")}.png`
			: "";
	const idleSrc = `/plant-animations/idle/${state}/stage${String(stage).padStart(2, "0")}.png`;
	const useTransition = showTransition && Boolean(transitionSrc);

	const handleTransitionComplete = useCallback(() => {
		setShowTransition(false);
		setTransitionFrom(null);
	}, []);

	if (loading) {
		return (
			<section className="mb-10 rounded-3xl border border-[#E7DDF0] bg-white p-5 sm:p-7 dark:border-[#51405F] dark:bg-[#241D2C]">
				<div className="h-5 w-36 animate-pulse rounded bg-[#F1EAFB] dark:bg-[#40334E]" />
				<div className="mt-4 h-32 animate-pulse rounded-2xl bg-[#FAF7FF] dark:bg-[#30283C]" />
			</section>
		);
	}

	return (
		<section className="mb-10 overflow-hidden rounded-3xl border border-[#E7DDF0] bg-gradient-to-br from-white via-[#FFFCFF] to-[#F4EDF9] p-5 shadow-sm sm:p-7 dark:border-[#51405F] dark:from-[#30283C] dark:via-[#292332] dark:to-[#352A40]">
			<div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-8">
				<div className="flex shrink-0 flex-col items-center justify-center rounded-2xl bg-[#F8F2FC] p-2 dark:bg-[#30283C]">
					{plant && (
						<PlantSprite
							src={useTransition ? transitionSrc : idleSrc}
							frames={useTransition ? 8 : stage <= 4 ? 1 : 8}
							columns={useTransition || stage >= 5 ? 4 : 1}
							duration={useTransition ? 100 : 125}
							loop={!useTransition}
							onComplete={handleTransitionComplete}
						/>
					)}
					<span className="mt-1 rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#795F9B] dark:bg-[#241D2C] dark:text-[#E8D9F5]">
						Stage {stage} / 11
					</span>
				</div>

				<div className="w-full min-w-0 flex-1 text-center sm:text-left">
					<div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
						<Sprout size={19} className="text-[#7D9A75]" />
						<h2 className="text-lg font-bold text-[#6F527F] dark:text-[#E8D9F5]">
							Your study garden
						</h2>
						{plant?.is_wet ? (
							<span className="rounded-full bg-[#E8F4F4] px-2.5 py-1 text-[11px] font-semibold text-[#568C91] dark:bg-[#263F42] dark:text-[#A8D5D2]">
								Well watered
							</span>
						) : (
							<span className="rounded-full bg-[#F7F0E5] px-2.5 py-1 text-[11px] font-semibold text-[#A27D4E] dark:bg-[#493A2D] dark:text-[#E0BD8B]">
								Needs attention
							</span>
						)}
					</div>
					<p className="mt-2 text-sm leading-relaxed text-[#887B91] dark:text-[#C0B2CA]">
						Your plant grows as you make meaningful progress on your mind maps.
					</p>

					{plant && (
						<>
							<div className="mt-5 flex items-center justify-between text-xs font-medium text-[#795F9B] dark:text-[#D9C3EC]">
								<span>
									{plant.growth_points.toFixed(2)} / 100 growth points
								</span>
								<span>
									{plant.stage >= 11
										? "Fully grown"
										: `${plant.points_to_next_stage.toFixed(2)} points to next stage`}
								</span>
							</div>
							<div
								className="mt-2 h-3 overflow-hidden rounded-full bg-[#EDE4F3] dark:bg-[#51405F]"
								role="progressbar"
								aria-label="Plant growth progress"
								aria-valuemin={0}
								aria-valuemax={100}
								aria-valuenow={plant.growth_points}
							>
								<div
									className="h-full rounded-full bg-gradient-to-r from-[#A8C49A] to-[#7FAD83] transition-all duration-700 dark:from-[#8EAF83] dark:to-[#719C78]"
									style={{ width: `${plant.growth_points}%` }}
								/>
							</div>
							<p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-[#9A8DA3] sm:justify-start dark:text-[#B7A9C2]">
								<Droplets size={14} />
								{plant.is_wet
									? "Recent study activity keeps your plant watered."
									: "Work on a mind map to water your plant again."}
							</p>
						</>
					)}

					{error && (
						<p
							role="alert"
							className="mt-3 text-xs text-[#A95F7D] dark:text-[#F0A6BE]"
						>
							{error}
						</p>
					)}
				</div>
			</div>
		</section>
	);
}
