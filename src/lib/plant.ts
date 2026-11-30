import { createClient } from "@/lib/supabase/client";

export type PlantState = {
	user_id: string;
	stage: number;
	growth_points: number;
	last_watered_at: string | null;
	created_at?: string;
	updated_at?: string;
};

export type PlantSnapshot = PlantState & {
	is_wet: boolean;
	points_to_next_stage: number;
	stage_progress: number;
};

export async function getOrCreatePlant(): Promise<PlantSnapshot> {
	const supabase = createClient();
	const { data, error } = await supabase.rpc("get_or_create_user_plant");

	if (error) throw error;
	if (!data || typeof data !== "object") {
		throw new Error("The plant service returned an invalid response.");
	}

	const plant = data as PlantState;
	const stage = Math.min(11, Math.max(1, Number(plant.stage) || 1));
	const growthPoints = Math.min(
		100,
		Math.max(0, Number(plant.growth_points) || 0),
	);
	const isWet =
		!!plant.last_watered_at &&
		Date.now() - new Date(plant.last_watered_at).getTime() <
			24 * 60 * 60 * 1000;

	const stageBase = (stage - 1) * 10;
	const stageProgress =
		stage >= 11
			? 100
			: Math.min(100, Math.max(0, ((growthPoints - stageBase) / 10) * 100));

	return {
		...plant,
		stage,
		growth_points: growthPoints,
		is_wet: isWet,
		points_to_next_stage:
			stage >= 11 ? 0 : Math.max(0, 10 - (growthPoints - stageBase)),
		stage_progress: stageProgress,
	};
}
