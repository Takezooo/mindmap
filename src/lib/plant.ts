import { createClient } from "@/lib/supabase/client";

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const GLOW_RECOVERY_REQUIREMENT = 30;

const STAGE_REQUIREMENTS: Record<number, number> = {
	1: 30,
	2: 35,
	3: 40,
	4: 45,
	5: 60,
	6: 75,
	7: 80,
	8: 100,
	9: 120,
	10: 150,
};

export type PlantState = {
	user_id: string;
	stage: number;
	growth_points: number;
	last_watered_at: string | null;
	pending_growth_bonus: number;
	drought_penalty_applied: boolean;
	glow_active: boolean;
	recovery_points: number;
	created_at?: string;
	updated_at?: string;
};

export type PlantSnapshot = PlantState & {
	is_wet: boolean;
	effective_glow_active: boolean;
	points_to_next_stage: number;
	next_stage_requirement: number;
	stage_progress: number;
	recovery_requirement: number;
	recovery_progress: number;
};

function getNextStageRequirement(stage: number): number {
	if (stage <= 10) {
		return STAGE_REQUIREMENTS[stage] ?? 30;
	}

	return 200 + 50 * (stage - 11);
}

function toNumber(value: unknown, fallback = 0): number {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : fallback;
}

export async function getOrCreatePlant(): Promise<PlantSnapshot> {
	const supabase = createClient();

	const { data, error } = await supabase.rpc("get_or_create_user_plant");

	if (error) throw error;

	if (!data || typeof data !== "object") {
		throw new Error("The plant service returned an invalid response.");
	}

	const plant = data as PlantState;

	const stage = Math.max(1, Math.floor(toNumber(plant.stage, 1)));
	const growthPoints = Math.max(0, toNumber(plant.growth_points));
	const pendingGrowthBonus = Math.max(0, toNumber(plant.pending_growth_bonus));
	const recoveryPoints = Math.min(
		GLOW_RECOVERY_REQUIREMENT,
		Math.max(0, toNumber(plant.recovery_points)),
	);

	const lastWateredTime = plant.last_watered_at
		? new Date(plant.last_watered_at).getTime()
		: 0;

	const hasValidWateringTime =
		Number.isFinite(lastWateredTime) && lastWateredTime > 0;

	const elapsedSinceWatering = hasValidWateringTime
		? Date.now() - lastWateredTime
		: Number.POSITIVE_INFINITY;

	const isWet =
		hasValidWateringTime &&
		elapsedSinceWatering >= 0 &&
		elapsedSinceWatering < DAY_IN_MS;

	const effectiveGlowActive =
		stage >= 11 && plant.glow_active !== false && isWet;

	const baseRequirement = getNextStageRequirement(stage);
	const nextStageRequirement = baseRequirement + pendingGrowthBonus;

	const pointsToNextStage = Math.max(0, nextStageRequirement - growthPoints);

	const stageProgress =
		nextStageRequirement > 0
			? Math.min(100, (growthPoints / nextStageRequirement) * 100)
			: 100;

	return {
		...plant,
		stage,
		growth_points: growthPoints,
		pending_growth_bonus: pendingGrowthBonus,
		drought_penalty_applied: plant.drought_penalty_applied ?? false,
		glow_active: plant.glow_active ?? true,
		recovery_points: recoveryPoints,
		is_wet: isWet,
		effective_glow_active: effectiveGlowActive,
		points_to_next_stage: pointsToNextStage,
		next_stage_requirement: nextStageRequirement,
		stage_progress: stageProgress,
		recovery_requirement: GLOW_RECOVERY_REQUIREMENT,
		recovery_progress: (recoveryPoints / GLOW_RECOVERY_REQUIREMENT) * 100,
	};
}
