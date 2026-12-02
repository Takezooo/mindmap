"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";

import {
	ArrowLeft,
	BookOpen,
	Copy,
	Plus,
	Pencil,
	Save,
	Trash2,
	Check,
	CheckCircle2,
	Clock3,
	RotateCcw,
	Shuffle,
	Volume2,
	VolumeX,
	X,
	XCircle,
	Sprout,
	Droplets,
} from "lucide-react";

import ThemeToggle from "@/components/theme/ThemeToggle";

import {
	completeFlashcardSession,
	createFlashcard,
	createFlashcardSession,
	deleteFlashcard,
	getFlashcardDeck,
	getFlashcards,
	getFlashcardSessionSummary,
	recordFlashcardReview,
	updateFlashcard,
	updateFlashcardDeck,
} from "@/lib/flashcards";

import type {
	Flashcard,
	FlashcardDeck,
	FlashcardSessionSummary,
	FlashcardType,
	FlashcardDifficulty,
	FlashcardOption,
} from "@/types/flashcard";

import type { PlantGrowthReward } from "@/lib/flashcards";

type StudyPhase = "ready" | "studying" | "completed";
type SoundType = "reveal" | "correct" | "incorrect" | "complete";

function shuffleFlashcards<T>(items: T[]): T[] {
	const shuffled = [...items];
	for (let index = shuffled.length - 1; index > 0; index -= 1) {
		const randomIndex = Math.floor(Math.random() * (index + 1));
		[shuffled[index], shuffled[randomIndex]] = [
			shuffled[randomIndex],
			shuffled[index],
		];
	}
	return shuffled;
}

export default function FlashcardDeckPage() {
	const router = useRouter();
	const params = useParams<{ deckId: string }>();

	const [deck, setDeck] = useState<FlashcardDeck | null>(null);
	const [cards, setCards] = useState<Flashcard[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [titleEditing, setTitleEditing] = useState(false);
	const [titleDraft, setTitleDraft] = useState("");
	const [titleSaving, setTitleSaving] = useState(false);
	const [titleError, setTitleError] = useState("");

	const [leaveModalOpen, setLeaveModalOpen] = useState(false);

	const [phase, setPhase] = useState<StudyPhase>("ready");
	const [sessionId, setSessionId] = useState<string | null>(null);
	const [shuffleEnabled, setShuffleEnabled] = useState(false);
	const [studyCards, setStudyCards] = useState<Flashcard[]>([]);

	const [currentIndex, setCurrentIndex] = useState(0);
	const [revealed, setRevealed] = useState(false);
	const [objectiveAnswer, setObjectiveAnswer] = useState("");
	const [answerFeedback, setAnswerFeedback] = useState<{
		isCorrect: boolean;
		userAnswer: string;
		correctAnswer: string;
	} | null>(null);
	const [submitting, setSubmitting] = useState(false);
	const [completionPending, setCompletionPending] = useState(false);

	const [reviewedCount, setReviewedCount] = useState(0);
	const [correctCount, setCorrectCount] = useState(0);
	const [incorrectCount, setIncorrectCount] = useState(0);

	const [summary, setSummary] = useState<FlashcardSessionSummary | null>(null);
	const [plantReward, setPlantReward] = useState<PlantGrowthReward | null>(
		null,
	);

	const [cardStartedAt, setCardStartedAt] = useState<number | null>(null);
	const [soundEnabled, setSoundEnabled] = useState(true);
	const [cardEditorOpen, setCardEditorOpen] = useState(false);
	const [editingCardId, setEditingCardId] = useState<string | null>(null);
	const [cardType, setCardType] = useState<FlashcardType>("standard");
	const [cardDifficulty, setCardDifficulty] =
		useState<FlashcardDifficulty>("medium");
	const [cardFront, setCardFront] = useState("");
	const [cardBack, setCardBack] = useState("");
	const [cardOptions, setCardOptions] = useState<FlashcardOption[]>([
		{ id: crypto.randomUUID(), text: "" },
		{ id: crypto.randomUUID(), text: "" },
		{ id: crypto.randomUUID(), text: "" },
		{ id: crypto.randomUUID(), text: "" },
	]);
	const [correctOptionId, setCorrectOptionId] = useState<string>("");
	const [cardSaving, setCardSaving] = useState(false);
	const [cardError, setCardError] = useState("");

	const audioContextRef = useRef<AudioContext | null>(null);

	const openTitleEditor = () => {
		if (!deck) return;
		setTitleDraft(deck.title);
		setTitleError("");
		setTitleEditing(true);
	};

	const cancelTitleEdit = () => {
		setTitleDraft(deck?.title ?? "");
		setTitleError("");
		setTitleEditing(false);
	};

	const saveDeckTitle = async () => {
		if (!deck) return;
		const nextTitle = titleDraft.trim();
		if (!nextTitle) {
			setTitleError("Deck title cannot be empty.");
			return;
		}
		if (nextTitle === deck.title) {
			setTitleEditing(false);
			setTitleError("");
			return;
		}

		try {
			setTitleSaving(true);
			setTitleError("");
			await updateFlashcardDeck(deck.id, { title: nextTitle });
			setDeck((current) =>
				current ? { ...current, title: nextTitle } : current,
			);
			setTitleEditing(false);
		} catch (saveError) {
			console.error(saveError);
			setTitleError(
				saveError instanceof Error
					? saveError.message
					: "Unable to update the deck title.",
			);
		} finally {
			setTitleSaving(false);
		}
	};

	const loadDeck = useCallback(async () => {
		try {
			setLoading(true);
			setError("");

			const [deckData, cardData] = await Promise.all([
				getFlashcardDeck(params.deckId),
				getFlashcards(params.deckId),
			]);

			setDeck(deckData);
			setCards(cardData);
		} catch (error) {
			console.error(error);

			if (
				error instanceof Error &&
				error.message.toLowerCase().includes("logged in")
			) {
				router.replace("/login");
				return;
			}

			setError("Unable to load this flashcard deck.");
		} finally {
			setLoading(false);
		}
	}, [params.deckId, router]);

	useEffect(() => {
		void loadDeck();
	}, [loadDeck]);

	useEffect(() => {
		const savedPreference = window.localStorage.getItem("mindmap-study-sound");

		setSoundEnabled(savedPreference !== "off");
	}, []);

	useEffect(() => {
		if (!leaveModalOpen) return;

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				setLeaveModalOpen(false);
			}
		};

		window.addEventListener("keydown", handleKeyDown);

		return () => {
			window.removeEventListener("keydown", handleKeyDown);
		};
	}, [leaveModalOpen]);

	const playSound = useCallback(
		(type: SoundType) => {
			if (!soundEnabled || typeof window === "undefined") return;

			try {
				const AudioContextConstructor =
					window.AudioContext ||
					(
						window as typeof window & {
							webkitAudioContext?: typeof AudioContext;
						}
					).webkitAudioContext;

				if (!AudioContextConstructor) return;

				const context =
					audioContextRef.current ?? new AudioContextConstructor();

				audioContextRef.current = context;

				if (context.state === "suspended") {
					void context.resume();
				}

				const sounds: Record<
					SoundType,
					{ frequencies: number[]; duration: number }
				> = {
					reveal: {
						frequencies: [440],
						duration: 0.12,
					},
					correct: {
						frequencies: [523, 659, 784],
						duration: 0.13,
					},
					incorrect: {
						frequencies: [220, 165],
						duration: 0.16,
					},
					complete: {
						frequencies: [523, 659, 784, 1046],
						duration: 0.16,
					},
				};

				const sound = sounds[type];
				const startTime = context.currentTime;

				sound.frequencies.forEach((frequency, index) => {
					const oscillator = context.createOscillator();
					const gain = context.createGain();

					const noteStart = startTime + index * 0.09;
					const noteEnd = noteStart + sound.duration;

					oscillator.type = "sine";
					oscillator.frequency.setValueAtTime(frequency, noteStart);

					gain.gain.setValueAtTime(0.0001, noteStart);
					gain.gain.exponentialRampToValueAtTime(0.055, noteStart + 0.025);
					gain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);

					oscillator.connect(gain);
					gain.connect(context.destination);

					oscillator.start(noteStart);
					oscillator.stop(noteEnd + 0.02);
				});
			} catch (error) {
				console.warn("Unable to play study sound:", error);
			}
		},
		[soundEnabled],
	);

	const toggleSound = () => {
		setSoundEnabled((previous) => {
			const next = !previous;
			window.localStorage.setItem("mindmap-study-sound", next ? "on" : "off");
			return next;
		});
	};

	const resetCardEditor = () => {
		setEditingCardId(null);
		setCardType("standard");
		setCardDifficulty("medium");
		setCardFront("");
		setCardBack("");
		const options = Array.from({ length: 4 }, () => ({
			id: crypto.randomUUID(),
			text: "",
		}));
		setCardOptions(options);
		setCorrectOptionId(options[0].id);
		setCardError("");
	};

	const openCreateCard = () => {
		resetCardEditor();
		setCardEditorOpen(true);
	};

	const openEditCard = (card: Flashcard) => {
		setEditingCardId(card.id);
		setCardType(card.type);
		setCardDifficulty(card.difficulty ?? "medium");
		setCardFront(card.front);
		setCardBack(card.back);
		const options = card.options?.length
			? card.options.map((option) => ({ ...option }))
			: [
					{ id: crypto.randomUUID(), text: "" },
					{ id: crypto.randomUUID(), text: "" },
				];
		setCardOptions(options);
		setCorrectOptionId(card.correct_option_id ?? options[0]?.id ?? "");
		setCardError("");
		setCardEditorOpen(true);
	};

	const saveCard = async () => {
		const front = cardFront.trim();
		const back = cardBack.trim();
		if (!front || !back) {
			setCardError("Question and answer are required.");
			return;
		}
		const options =
			cardType === "multiple_choice"
				? cardOptions
						.filter((option) => option.text.trim())
						.map((option) => ({ ...option, text: option.text.trim() }))
				: [];
		if (cardType === "multiple_choice" && options.length < 2) {
			setCardError("Multiple-choice cards need at least two options.");
			return;
		}
		if (
			cardType === "multiple_choice" &&
			!options.some((option) => option.id === correctOptionId)
		) {
			setCardError("Select the correct option.");
			return;
		}
		const payload = {
			deck_id: params.deckId,
			source_map_id: null,
			source_node_id: null,
			type: cardType,
			difficulty: cardDifficulty,
			front,
			back,
			options,
			correct_option_id:
				cardType === "multiple_choice" ? correctOptionId : null,
			position: editingCardId
				? (cards.find((card) => card.id === editingCardId)?.position ??
					cards.length)
				: cards.length,
		};
		try {
			setCardSaving(true);
			setCardError("");
			if (editingCardId) await updateFlashcard(editingCardId, payload);
			else await createFlashcard(payload);
			await loadDeck();
			setCardEditorOpen(false);
			resetCardEditor();
		} catch (err) {
			console.error(err);
			setCardError(
				err instanceof Error ? err.message : "Unable to save this flashcard.",
			);
		} finally {
			setCardSaving(false);
		}
	};

	const duplicateCard = async (card: Flashcard) => {
		try {
			setCardSaving(true);
			setCardError("");
			await createFlashcard({
				deck_id: params.deckId,
				source_map_id: card.source_map_id,
				source_node_id: null,
				type: card.type,
				difficulty: card.difficulty ?? "medium",
				front: card.front,
				back: card.back,
				options: card.options ?? [],
				correct_option_id: card.correct_option_id ?? null,
				position: cards.length,
			});
			await loadDeck();
		} catch (err) {
			console.error(err);
			setCardError(
				err instanceof Error
					? err.message
					: "Unable to duplicate this flashcard.",
			);
		} finally {
			setCardSaving(false);
		}
	};

	const removeCard = async (card: Flashcard) => {
		if (!window.confirm("Delete this flashcard? This cannot be undone."))
			return;
		try {
			setCardSaving(true);
			setCardError("");
			await deleteFlashcard(card.id);
			await loadDeck();
		} catch (err) {
			console.error(err);
			setCardError(
				err instanceof Error ? err.message : "Unable to delete this flashcard.",
			);
		} finally {
			setCardSaving(false);
		}
	};

	const currentCard = studyCards[currentIndex];

	const startStudySession = async () => {
		try {
			setSubmitting(true);
			setError("");

			if (cards.length === 0) {
				throw new Error("This deck has no flashcards to study.");
			}

			const session = await createFlashcardSession(params.deckId);

			setSessionId(session.id);
			setStudyCards(shuffleEnabled ? shuffleFlashcards(cards) : [...cards]);
			setCurrentIndex(0);
			setReviewedCount(0);
			setCorrectCount(0);
			setIncorrectCount(0);
			setRevealed(false);
			setObjectiveAnswer("");
			setAnswerFeedback(null);
			setSummary(null);
			setPlantReward(null);
			setCompletionPending(false);
			setCardStartedAt(Date.now());

			setPhase("studying");
		} catch (error) {
			console.error(error);

			setError(
				error instanceof Error
					? error.message
					: "Unable to start the study session.",
			);
		} finally {
			setSubmitting(false);
		}
	};

	const shuffleRemainingCards = () => {
		if (
			phase !== "studying" ||
			submitting ||
			completionPending ||
			answerFeedback ||
			currentIndex >= studyCards.length - 1
		)
			return;

		setStudyCards((previous) => [
			...previous.slice(0, currentIndex),
			...shuffleFlashcards(previous.slice(currentIndex)),
		]);
		setRevealed(false);
		setObjectiveAnswer("");
		setAnswerFeedback(null);
		setCardStartedAt(Date.now());
	};

	const retrySessionCompletion = async () => {
		if (!sessionId || submitting || !completionPending) return;

		try {
			setSubmitting(true);
			setError("");

			const completed = await completeFlashcardSession(sessionId);

			// The RPC is idempotent, so retrying cannot award the reward twice.
			setPlantReward(completed.plant_reward);

			// Refresh plant data after successful server-side completion.
			window.dispatchEvent(new Event("plant:refresh"));

			const sessionSummary = await getFlashcardSessionSummary(completed.id);

			setSummary(sessionSummary);
			setCompletionPending(false);
			setPhase("completed");
			playSound("complete");
		} catch (error) {
			console.error(error);
			setError(
				"Your final answer is saved, but the results could not be loaded. Try again.",
			);
		} finally {
			setSubmitting(false);
		}
	};

	const normalizeAnswer = (value: string) =>
		value.trim().toLocaleLowerCase().replace(/\s+/g, " ");

	const finishOrAdvance = async () => {
		if (!sessionId || !currentCard) return;

		if (currentIndex + 1 < studyCards.length) {
			setCurrentIndex((previous) => previous + 1);
			setRevealed(false);
			setObjectiveAnswer("");
			setAnswerFeedback(null);
			setCardStartedAt(Date.now());
			return;
		}

		setCompletionPending(true);

		try {
			const completed = await completeFlashcardSession(sessionId);

			// Capture the actual amount awarded after applying the daily cap.
			setPlantReward(completed.plant_reward);

			// Notify the plant UI to reload its data.
			window.dispatchEvent(new Event("plant:refresh"));

			const sessionSummary = await getFlashcardSessionSummary(completed.id);

			setSummary(sessionSummary);
			setCompletionPending(false);
			setPhase("completed");
			playSound("complete");
		} catch (completionError) {
			console.error(completionError);
			setError(
				"Your final answer has been saved, but the results could not be loaded. Try again.",
			);
		}
	};

	const recordAnswer = async (
		isCorrect: boolean,
		userAnswer: string | null,
		showFeedback: boolean,
		correctAnswer = currentCard?.back ?? "",
	) => {
		if (
			!sessionId ||
			!currentCard ||
			submitting ||
			completionPending ||
			answerFeedback
		) {
			return;
		}

		try {
			setSubmitting(true);
			setError("");

			const responseTimeMs = cardStartedAt ? Date.now() - cardStartedAt : 0;

			await recordFlashcardReview({
				cardId: currentCard.id,
				sessionId,
				isCorrect,
				userAnswer,
				responseTimeMs,
			});

			setReviewedCount((previous) => previous + 1);

			if (isCorrect) {
				setCorrectCount((previous) => previous + 1);
				playSound("correct");
			} else {
				setIncorrectCount((previous) => previous + 1);
				playSound("incorrect");
			}

			if (showFeedback) {
				setAnswerFeedback({
					isCorrect,
					userAnswer: userAnswer ?? "",
					correctAnswer,
				});
			} else {
				await finishOrAdvance();
			}
		} catch (error) {
			console.error(error);
			setError(
				error instanceof Error ? error.message : "Unable to save your answer.",
			);
		} finally {
			setSubmitting(false);
		}
	};

	const submitObjectiveAnswer = () => {
		if (!currentCard || !objectiveAnswer.trim()) return;

		if (currentCard.type === "multiple_choice") {
			const selectedOption = currentCard.options?.find(
				(option) => option.id === objectiveAnswer,
			);
			const correctOption = currentCard.options?.find(
				(option) => option.id === currentCard.correct_option_id,
			);
			const isCorrect =
				Boolean(selectedOption) &&
				selectedOption?.id === currentCard.correct_option_id;

			void recordAnswer(
				isCorrect,
				selectedOption?.text ?? objectiveAnswer,
				true,
				correctOption?.text ?? currentCard.back,
			);
			return;
		}

		const submittedAnswer = objectiveAnswer.trim();
		const isCorrect =
			normalizeAnswer(submittedAnswer) === normalizeAnswer(currentCard.back);

		void recordAnswer(isCorrect, submittedAnswer, true, currentCard.back);
	};

	const submitAnswer = (isCorrect: boolean) => {
		if (!revealed || !currentCard) return;
		void recordAnswer(
			isCorrect,
			isCorrect ? "Self-graded: correct" : "Self-graded: incorrect",
			false,
		);
	};

	const continueAfterFeedback = async () => {
		if (!answerFeedback || submitting || completionPending) return;
		setAnswerFeedback(null);
		await finishOrAdvance();
	};

	const returnToDashboard = () => {
		if (submitting || completionPending) return;

		if (phase === "studying") {
			setLeaveModalOpen(true);
			return;
		}

		router.push("/dashboard");
	};

	const confirmLeaveSession = () => {
		setLeaveModalOpen(false);
		router.push("/dashboard");
	};

	const revealAnswer = () => {
		if (revealed || submitting) return;

		setRevealed(true);
		playSound("reveal");
	};

	const progress =
		studyCards.length > 0 ? (reviewedCount / studyCards.length) * 100 : 0;

	if (loading) {
		return (
			<main className="flashcard-study-page flex min-h-[100dvh] items-center justify-center bg-[#FAF7FF] dark:bg-[#17131F]">
				<div className="h-8 w-8 animate-spin rounded-full border-4 border-[#E7DDF0] border-t-[#9B7EBD] dark:border-[#51405F] dark:border-t-[#B18BCF]" />
			</main>
		);
	}

	if (error && !deck) {
		return (
			<main className="flashcard-study-page flex min-h-[100dvh] items-center justify-center bg-[#FAF7FF] p-5 text-[#493C55] dark:bg-[#17131F] dark:text-[#EEE7F5]">
				<div className="text-center">
					<p className="text-sm text-[#A95F7D]">{error}</p>

					<button
						type="button"
						onClick={() => router.push("/dashboard")}
						className="study-primary-button mt-5 rounded-xl bg-[#795F9B] px-5 py-3 text-sm font-semibold text-white"
					>
						Return to dashboard
					</button>
				</div>
			</main>
		);
	}

	if (!deck) return null;

	return (
		<main className="flashcard-study-page min-h-[100dvh] bg-[#FAF7FF] px-4 py-6 text-[#493C55] dark:bg-[#17131F] dark:text-[#EEE7F5] sm:px-8 sm:py-10">
			<div className="mx-auto max-w-4xl">
				<header className="mb-8 flex items-center justify-between gap-3">
					<button
						type="button"
						onClick={returnToDashboard}
						className="study-back-button inline-flex items-center gap-2 rounded-xl border border-[#E7DDF0] bg-white px-4 py-2.5 text-sm font-semibold text-[#795F9B] shadow-sm transition hover:border-[#C9B2DE] hover:bg-[#F8F3FC] dark:border-[#51405F] dark:bg-[#241E2D] dark:text-[#DFCAF1] dark:hover:border-[#806A96] dark:hover:bg-[#352B40]"
					>
						<ArrowLeft size={17} />
						<span>Back to dashboard</span>
					</button>

					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={toggleSound}
							aria-label={
								soundEnabled ? "Mute study sounds" : "Enable study sounds"
							}
							title={soundEnabled ? "Mute study sounds" : "Enable study sounds"}
							className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E7DDF0] bg-white text-[#795F9B] shadow-sm transition hover:bg-[#F1EAFB] dark:border-[#51405F] dark:bg-[#241E2D] dark:text-[#DFCAF1] dark:hover:bg-[#352B40]"
						>
							{soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
						</button>

						<ThemeToggle />
					</div>
				</header>

				{phase === "ready" && (
					<section className="study-panel rounded-2xl border border-[#E7DDF0] bg-white p-6 shadow-sm dark:border-[#51405F] dark:bg-[#241E2D] sm:p-10">
						<div className="study-icon-glow inline-flex rounded-xl bg-[#F1EAFB] p-4 text-[#795F9B] dark:bg-[#352B40] dark:text-[#DFCAF1]">
							<BookOpen size={28} />
						</div>

						{titleEditing ? (
							<div className="mt-5 max-w-2xl">
								<div className="flex flex-wrap items-center gap-2">
									<input
										type="text"
										value={titleDraft}
										onChange={(event) => setTitleDraft(event.target.value)}
										onKeyDown={(event) => {
											if (event.key === "Enter") void saveDeckTitle();
											if (event.key === "Escape") cancelTitleEdit();
										}}
										autoFocus
										maxLength={100}
										aria-label="Flashcard deck title"
										className="min-w-0 flex-1 rounded-xl border border-[#DCCBE8] bg-white px-3 py-2 text-xl font-bold text-[#6F527F] outline-none focus:border-[#9B7EBD] focus:ring-2 focus:ring-[#E9DDF4] dark:border-[#51405F] dark:bg-[#211B2A] dark:text-[#DFCAF4] sm:text-2xl"
									/>
									<button
										type="button"
										onClick={() => void saveDeckTitle()}
										disabled={titleSaving}
										className="inline-flex items-center gap-2 rounded-xl bg-[#795F9B] px-3 py-2 text-sm font-semibold text-white transition hover:bg-[#684D89] disabled:opacity-50"
									>
										<Save size={16} /> {titleSaving ? "Saving..." : "Save"}
									</button>
									<button
										type="button"
										onClick={cancelTitleEdit}
										disabled={titleSaving}
										aria-label="Cancel title edit"
										className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E7DDF0] text-[#795F9B] hover:bg-[#F8F3FC] disabled:opacity-50 dark:border-[#51405F] dark:text-[#DFCAF1] dark:hover:bg-[#352B40]"
									>
										<X size={17} />
									</button>
								</div>
								{titleError && (
									<p className="mt-2 text-sm text-[#A95F7D]">{titleError}</p>
								)}
							</div>
						) : (
							<div className="mt-5 flex flex-wrap items-center gap-3">
								<h1 className="break-words text-2xl font-bold text-[#6F527F] dark:text-[#DFCAF4] sm:text-3xl">
									{deck.title}
								</h1>
								<button
									type="button"
									onClick={openTitleEditor}
									aria-label="Edit deck title"
									title="Edit deck title"
									className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E7DDF0] text-[#795F9B] transition hover:bg-[#F8F3FC] dark:border-[#51405F] dark:text-[#DFCAF1] dark:hover:bg-[#352B40]"
								>
									<Pencil size={16} />
								</button>
							</div>
						)}

						{deck.description && (
							<p className="mt-3 text-sm leading-relaxed text-[#887B91] dark:text-[#B8A8C6]">
								{deck.description}
							</p>
						)}

						<div className="mt-6 border-t border-[#E7DDF0] pt-5 dark:border-[#51405F]">
							<div className="flex flex-wrap items-center justify-between gap-3">
								<div className="flex flex-wrap items-center gap-3">
									<p className="text-sm text-[#887B91] dark:text-[#B8A8C6]">
										{cards.length} flashcard{cards.length === 1 ? "" : "s"}
									</p>
									<button
										type="button"
										onClick={() => setShuffleEnabled((previous) => !previous)}
										aria-pressed={shuffleEnabled}
										className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${shuffleEnabled ? "border-[#9B7EBD] bg-[#F1EAFB] text-[#6F527F] dark:bg-[#352B40] dark:text-[#DFCAF4]" : "border-[#E7DDF0] text-[#795F9B] hover:bg-[#F8F3FC] dark:border-[#51405F] dark:text-[#DFCAF1] dark:hover:bg-[#352B40]"}`}
									>
										<Shuffle size={14} />
										Shuffle {shuffleEnabled ? "on" : "off"}
									</button>
								</div>
								<button
									type="button"
									onClick={openCreateCard}
									className="inline-flex items-center gap-2 rounded-xl bg-[#795F9B] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#684D89]"
								>
									<Plus size={16} /> Add flashcard
								</button>
							</div>

							{cardEditorOpen && (
								<div className="mt-5 rounded-xl border border-[#DCCBE8] bg-[#FAF7FF] p-5 dark:border-[#51405F] dark:bg-[#211B2A]">
									<div className="mb-4 flex items-center justify-between gap-3">
										<h2 className="font-semibold text-[#6F527F] dark:text-[#DFCAF4]">
											{editingCardId ? "Edit flashcard" : "Create flashcard"}
										</h2>
										<button
											type="button"
											onClick={() => {
												setCardEditorOpen(false);
												resetCardEditor();
											}}
											className="text-sm text-[#887B91] hover:text-[#6F527F] dark:text-[#B8A8C6]"
										>
											Cancel
										</button>
									</div>
									<div className="grid gap-3 sm:grid-cols-2">
										<label className="text-xs font-semibold text-[#795F9B] dark:text-[#DFCAF1]">
											Card type
											<select
												value={cardType}
												onChange={(event) =>
													setCardType(event.target.value as FlashcardType)
												}
												className="mt-1 w-full rounded-lg border border-[#DCCBE8] bg-white px-3 py-2.5 text-sm text-[#493C55] dark:border-[#51405F] dark:bg-[#2B2335] dark:text-[#EEE7F5]"
											>
												<option value="standard">Standard</option>
												<option value="multiple_choice">Multiple choice</option>
												<option value="fill_blank">Fill in the blanks</option>
												<option value="true_false">True or false</option>
												<option value="definition_term">
													Definition and term
												</option>
												<option value="custom">Custom</option>
											</select>
										</label>
										<label className="text-xs font-semibold text-[#795F9B] dark:text-[#DFCAF1]">
											Difficulty
											<select
												value={cardDifficulty}
												onChange={(event) =>
													setCardDifficulty(
														event.target.value as FlashcardDifficulty,
													)
												}
												className="mt-1 w-full rounded-lg border border-[#DCCBE8] bg-white px-3 py-2.5 text-sm text-[#493C55] dark:border-[#51405F] dark:bg-[#2B2335] dark:text-[#EEE7F5]"
											>
												<option value="easy">Easy</option>
												<option value="medium">Medium</option>
												<option value="hard">Hard</option>
											</select>
										</label>
									</div>
									<label className="mt-3 block text-xs font-semibold text-[#795F9B] dark:text-[#DFCAF1]">
										Question / front
										<textarea
											value={cardFront}
											onChange={(event) => setCardFront(event.target.value)}
											rows={3}
											className="mt-1 w-full resize-y rounded-lg border border-[#DCCBE8] bg-white px-3 py-2.5 text-sm font-normal text-[#493C55] dark:border-[#51405F] dark:bg-[#2B2335] dark:text-[#EEE7F5]"
											placeholder="Enter the question"
										/>
									</label>
									<label className="mt-3 block text-xs font-semibold text-[#795F9B] dark:text-[#DFCAF1]">
										Answer / back
										<textarea
											value={cardBack}
											onChange={(event) => setCardBack(event.target.value)}
											rows={3}
											className="mt-1 w-full resize-y rounded-lg border border-[#DCCBE8] bg-white px-3 py-2.5 text-sm font-normal text-[#493C55] dark:border-[#51405F] dark:bg-[#2B2335] dark:text-[#EEE7F5]"
											placeholder="Enter the answer"
										/>
									</label>
									{cardType === "multiple_choice" && (
										<div className="mt-4 space-y-2">
											<p className="text-xs font-semibold text-[#795F9B] dark:text-[#DFCAF1]">
												Options — select the correct answer
											</p>
											{cardOptions.map((option, index) => (
												<div
													key={option.id}
													className="flex items-center gap-2"
												>
													<input
														type="radio"
														name="correct-option"
														checked={correctOptionId === option.id}
														onChange={() => setCorrectOptionId(option.id)}
														aria-label={`Mark option ${index + 1} correct`}
													/>
													<input
														value={option.text}
														onChange={(event) =>
															setCardOptions((previous) =>
																previous.map((item) =>
																	item.id === option.id
																		? { ...item, text: event.target.value }
																		: item,
																),
															)
														}
														placeholder={`Option ${index + 1}`}
														className="min-w-0 flex-1 rounded-lg border border-[#DCCBE8] bg-white px-3 py-2 text-sm text-[#493C55] dark:border-[#51405F] dark:bg-[#2B2335] dark:text-[#EEE7F5]"
													/>
													<button
														type="button"
														onClick={() => {
															setCardOptions((previous) =>
																previous.filter(
																	(item) => item.id !== option.id,
																),
															);
															if (correctOptionId === option.id)
																setCorrectOptionId("");
														}}
														disabled={cardOptions.length <= 2}
														className="rounded-lg px-2 py-2 text-xs text-[#A95F7D] disabled:opacity-30"
													>
														Remove
													</button>
												</div>
											))}
											<button
												type="button"
												onClick={() =>
													setCardOptions((previous) => [
														...previous,
														{ id: crypto.randomUUID(), text: "" },
													])
												}
												className="text-xs font-semibold text-[#795F9B] dark:text-[#DFCAF1]"
											>
												+ Add option
											</button>
										</div>
									)}
									{cardError && (
										<p className="mt-3 text-sm text-[#A95F7D]">{cardError}</p>
									)}
									<div className="mt-4 flex justify-end">
										<button
											type="button"
											onClick={saveCard}
											disabled={cardSaving}
											className="inline-flex items-center gap-2 rounded-xl bg-[#795F9B] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
										>
											<Save size={16} />
											{cardSaving
												? "Saving..."
												: editingCardId
													? "Save changes"
													: "Create card"}
										</button>
									</div>
								</div>
							)}

							{cards.length === 0 ? (
								<div className="mt-5 rounded-xl border border-dashed border-[#DCCBE8] p-8 text-center dark:border-[#51405F]">
									<BookOpen size={28} className="mx-auto text-[#9B7EBD]" />
									<p className="mt-3 text-sm text-[#887B91] dark:text-[#B8A8C6]">
										No flashcards yet. Add your first card above.
									</p>
								</div>
							) : (
								<div className="mt-5 space-y-3">
									{cards.map((card, index) => (
										<article
											key={card.id}
											className="rounded-xl border border-[#E7DDF0] bg-white p-4 dark:border-[#51405F] dark:bg-[#2B2335]"
										>
											<div className="flex flex-wrap items-start justify-between gap-3">
												<div className="min-w-0 flex-1">
													<div className="mb-2 flex flex-wrap items-center gap-2">
														<span className="rounded-full bg-[#F1EAFB] px-2.5 py-1 text-[10px] font-semibold uppercase text-[#795F9B] dark:bg-[#352B40] dark:text-[#DFCAF4]">
															{card.type.replaceAll("_", " ")}
														</span>
														<span className="text-[10px] text-[#A397AC]">
															{card.difficulty ?? "medium"}
														</span>
														<span className="text-[10px] text-[#A397AC]">
															#{index + 1}
														</span>
													</div>
													<p className="whitespace-pre-wrap break-words text-sm font-semibold text-[#6F527F] dark:text-[#DFCAF4]">
														{card.front}
													</p>
													<p className="mt-2 whitespace-pre-wrap break-words text-xs text-[#887B91] dark:text-[#B8A8C6]">
														{card.back}
													</p>
												</div>
												<div className="flex shrink-0 items-center gap-1">
													<button
														type="button"
														title="Edit card"
														onClick={() => openEditCard(card)}
														className="rounded-lg p-2 text-[#795F9B] hover:bg-[#F1EAFB] dark:text-[#DFCAF1] dark:hover:bg-[#352B40]"
													>
														<Pencil size={15} />
													</button>
													<button
														type="button"
														title="Duplicate card"
														onClick={() => duplicateCard(card)}
														disabled={cardSaving}
														className="rounded-lg p-2 text-[#795F9B] hover:bg-[#F1EAFB] disabled:opacity-40 dark:text-[#DFCAF1] dark:hover:bg-[#352B40]"
													>
														<Copy size={15} />
													</button>
													<button
														type="button"
														title="Delete card"
														onClick={() => removeCard(card)}
														disabled={cardSaving}
														className="rounded-lg p-2 text-[#A95F7D] hover:bg-[#FFF5F7] disabled:opacity-40 dark:hover:bg-[#3B2633]"
													>
														<Trash2 size={15} />
													</button>
												</div>
											</div>
										</article>
									))}
								</div>
							)}
							{cardError && !cardEditorOpen && (
								<p className="mt-3 text-sm text-[#A95F7D]">{cardError}</p>
							)}
							<div className="mt-6 border-t border-[#E7DDF0] pt-5 dark:border-[#51405F]">
								<p className="text-sm text-[#887B91] dark:text-[#B8A8C6]">
									When your cards are ready, start a study session.
								</p>
								<button
									type="button"
									onClick={startStudySession}
									disabled={submitting || cards.length === 0}
									className="study-primary-button mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-[#795F9B] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#684D89] disabled:cursor-not-allowed disabled:opacity-50"
								>
									<BookOpen size={17} />
									{submitting ? "Starting..." : "Start studying"}
								</button>
							</div>
						</div>
						{error && (
							<p className="mt-4 text-center text-sm text-[#A95F7D]">{error}</p>
						)}
					</section>
				)}

				{phase === "studying" && currentCard && (
					<section>
						<div className="mb-6 flex items-center justify-between gap-4">
							<div className="min-w-0">
								<h1 className="truncate text-lg font-bold text-[#6F527F] dark:text-[#DFCAF4]">
									{deck.title}
								</h1>
								<p className="mt-1 text-xs text-[#887B91] dark:text-[#B8A8C6]">
									Card {currentIndex + 1} of {studyCards.length}
								</p>
							</div>

							<div className="flex shrink-0 items-center gap-3">
								<span className="text-xs text-[#887B91] dark:text-[#B8A8C6]">
									{reviewedCount} reviewed
								</span>
								<button
									type="button"
									onClick={shuffleRemainingCards}
									disabled={
										submitting ||
										completionPending ||
										Boolean(answerFeedback) ||
										currentIndex >= studyCards.length - 1
									}
									title="Shuffle the current and remaining cards"
									className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7DDF0] bg-white px-3 py-2 text-xs font-semibold text-[#795F9B] transition hover:bg-[#F8F3FC] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[#51405F] dark:bg-[#241E2D] dark:text-[#DFCAF1] dark:hover:bg-[#352B40]"
								>
									<Shuffle size={14} />
									Shuffle remaining
								</button>
							</div>
						</div>

						<div
							className="h-2 overflow-hidden rounded-full bg-[#E7DDF0] dark:bg-[#352B40]"
							role="progressbar"
							aria-label="Study progress"
							aria-valuenow={reviewedCount}
							aria-valuemin={0}
							aria-valuemax={studyCards.length}
						>
							<div
								className="study-progress-fill h-full rounded-full bg-[#9B7EBD] dark:bg-[#B18BCF]"
								style={{ width: `${progress}%` }}
							/>
						</div>

						<div
							key={currentCard.id}
							className="study-card study-panel mt-8 rounded-2xl border border-[#E7DDF0] bg-white p-6 shadow-sm dark:border-[#51405F] dark:bg-[#241E2D] sm:p-10"
						>
							<div className="flex items-center justify-between">
								<span className="rounded-full bg-[#F1EAFB] px-3 py-1 text-xs font-semibold text-[#795F9B] dark:bg-[#352B40] dark:text-[#DFCAF4]">
									{revealed ? "ANSWER" : "QUESTION"}
								</span>

								<span className="text-xs text-[#A397AC] dark:text-[#A99BB5]">
									{currentCard.type.replace("_", " ")}
								</span>
							</div>

							<div className="flex min-h-[220px] flex-col items-center justify-center py-8 text-center">
								<p className="mb-5 text-xl font-semibold leading-relaxed text-[#6F527F] dark:text-[#DFCAF4] sm:text-2xl">
									{currentCard.front}
								</p>

								{currentCard.type === "multiple_choice" && !answerFeedback && (
									<div className="w-full space-y-2 text-left">
										{(currentCard.options ?? []).map((option) => (
											<button
												key={option.id}
												type="button"
												onClick={() => setObjectiveAnswer(option.id)}
												disabled={submitting}
												className={`w-full rounded-xl border px-4 py-3 text-left text-sm transition ${
													objectiveAnswer === option.id
														? "border-[#9B7EBD] bg-[#F1EAFB] text-[#6F527F] dark:bg-[#352B40] dark:text-[#DFCAF4]"
														: "border-[#E7DDF0] bg-white text-[#6F527F] hover:bg-[#FAF7FF] dark:border-[#51405F] dark:bg-[#2B2335] dark:text-[#EEE7F5]"
												}`}
											>
												{option.text}
											</button>
										))}
									</div>
								)}

								{currentCard.type === "true_false" && !answerFeedback && (
									<div className="grid w-full grid-cols-2 gap-3">
										{["True", "False"].map((value) => (
											<button
												key={value}
												type="button"
												onClick={() => setObjectiveAnswer(value)}
												disabled={submitting}
												className={`rounded-xl border px-4 py-3 text-sm font-semibold transition ${
													objectiveAnswer === value
														? "border-[#9B7EBD] bg-[#F1EAFB] text-[#6F527F] dark:bg-[#352B40] dark:text-[#DFCAF4]"
														: "border-[#E7DDF0] bg-white text-[#6F527F] hover:bg-[#FAF7FF] dark:border-[#51405F] dark:bg-[#2B2335] dark:text-[#EEE7F5]"
												}`}
											>
												{value}
											</button>
										))}
									</div>
								)}

								{currentCard.type === "fill_blank" && !answerFeedback && (
									<input
										type="text"
										value={objectiveAnswer}
										onChange={(event) => setObjectiveAnswer(event.target.value)}
										onKeyDown={(event) => {
											if (event.key === "Enter") submitObjectiveAnswer();
										}}
										placeholder="Type your answer"
										disabled={submitting}
										className="w-full rounded-xl border border-[#DCCBE8] bg-white px-4 py-3 text-sm text-[#493C55] outline-none focus:border-[#9B7EBD] dark:border-[#51405F] dark:bg-[#2B2335] dark:text-[#EEE7F5]"
									/>
								)}

								{(currentCard.type === "standard" ||
									currentCard.type === "definition_term" ||
									currentCard.type === "custom") &&
									revealed && (
										<p className="whitespace-pre-wrap break-words text-lg font-medium text-[#887B91] dark:text-[#B8A8C6]">
											{currentCard.back}
										</p>
									)}

								{answerFeedback && (
									<div className="w-full rounded-xl border border-[#DCCBE8] bg-[#FAF7FF] p-4 text-left dark:border-[#51405F] dark:bg-[#211B2A]">
										<p
											className={`text-sm font-semibold ${
												answerFeedback.isCorrect
													? "text-[#4C916B] dark:text-[#9DD5B2]"
													: "text-[#A95F7D] dark:text-[#F0B6C7]"
											}`}
										>
											{answerFeedback.isCorrect ? "Correct" : "Incorrect"}
										</p>
										<p className="mt-2 text-xs text-[#887B91] dark:text-[#B8A8C6]">
											Your answer: {answerFeedback.userAnswer || "—"}
										</p>
										<p className="mt-1 whitespace-pre-wrap text-sm font-medium text-[#6F527F] dark:text-[#DFCAF4]">
											Correct answer: {answerFeedback.correctAnswer}
										</p>
									</div>
								)}
							</div>

							{answerFeedback ? (
								<button
									type="button"
									onClick={continueAfterFeedback}
									disabled={submitting}
									className="study-primary-button w-full rounded-xl bg-[#795F9B] px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-[#684D89] disabled:opacity-50"
								>
									{submitting
										? "Saving..."
										: currentIndex + 1 < studyCards.length
											? "Continue"
											: "Finish session"}
								</button>
							) : !completionPending &&
							  (currentCard.type === "multiple_choice" ||
									currentCard.type === "fill_blank" ||
									currentCard.type === "true_false") ? (
								<button
									type="button"
									onClick={submitObjectiveAnswer}
									disabled={submitting || !objectiveAnswer.trim()}
									className="study-primary-button w-full rounded-xl bg-[#795F9B] px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-[#684D89] disabled:cursor-not-allowed disabled:opacity-50"
								>
									{submitting ? "Checking..." : "Submit answer"}
								</button>
							) : !completionPending && !revealed ? (
								<button
									type="button"
									onClick={revealAnswer}
									className="study-primary-button w-full rounded-xl bg-[#795F9B] px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-[#684D89]"
								>
									Reveal answer
								</button>
							) : completionPending ? (
								<div className="rounded-xl border border-[#DCCBE8] bg-[#FAF7FF] p-5 text-center dark:border-[#51405F] dark:bg-[#211B2A]">
									<CheckCircle2 size={25} className="mx-auto text-[#4C916B]" />
									<p className="mt-2 text-sm font-semibold text-[#6F527F] dark:text-[#DFCAF4]">
										Your final answer has been saved.
									</p>
									<p className="mt-1 text-xs text-[#887B91] dark:text-[#B8A8C6]">
										We just need to finish preparing your results.
									</p>
									<button
										type="button"
										onClick={retrySessionCompletion}
										disabled={submitting}
										className="study-primary-button mt-4 rounded-xl bg-[#795F9B] px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
									>
										{submitting ? "Preparing results..." : "Retry results"}
									</button>
								</div>
							) : (
								<div>
									<p className="mb-4 text-center text-sm font-medium text-[#887B91] dark:text-[#B8A8C6]">
										Did you get it right?
									</p>

									<div className="grid grid-cols-2 gap-3">
										<button
											type="button"
											onClick={() => submitAnswer(false)}
											disabled={submitting}
											className="study-answer-button study-incorrect-button inline-flex items-center justify-center gap-2 rounded-xl border border-[#E8C9D2] bg-[#FFF5F7] px-4 py-3.5 text-sm font-semibold text-[#A95F7D] transition hover:bg-[#FCE8ED] disabled:opacity-50 dark:border-[#754452] dark:bg-[#3B2633] dark:text-[#F0B6C7] dark:hover:bg-[#452A36]"
										>
											<X size={18} />
											Incorrect
										</button>

										<button
											type="button"
											onClick={() => submitAnswer(true)}
											disabled={submitting}
											className="study-answer-button study-correct-button inline-flex items-center justify-center gap-2 rounded-xl border border-[#C8E4D5] bg-[#F1FAF5] px-4 py-3.5 text-sm font-semibold text-[#4C916B] transition hover:bg-[#E4F5EB] disabled:opacity-50 dark:border-[#426B54] dark:bg-[#243A30] dark:text-[#9DD5B2] dark:hover:bg-[#2B4738]"
										>
											<Check size={18} />
											Correct
										</button>
									</div>
								</div>
							)}

							{error && (
								<p className="mt-4 text-center text-sm text-[#A95F7D]">
									{error}
								</p>
							)}

							{submitting && !completionPending && (
								<p className="mt-4 text-center text-xs text-[#887B91] dark:text-[#B8A8C6]">
									Saving your answer...
								</p>
							)}
						</div>

						<div className="mt-6 flex items-center justify-center gap-6 text-xs text-[#887B91] dark:text-[#B8A8C6]">
							<span className="inline-flex items-center gap-1.5">
								<CheckCircle2 size={15} className="text-[#4C916B]" />
								{correctCount} correct
							</span>

							<span className="inline-flex items-center gap-1.5">
								<XCircle size={15} className="text-[#A95F7D]" />
								{incorrectCount} incorrect
							</span>
						</div>
					</section>
				)}

				{phase === "completed" && summary && (
					<section className="study-panel rounded-2xl border border-[#E7DDF0] bg-white p-6 shadow-sm dark:border-[#51405F] dark:bg-[#241E2D] sm:p-10">
						<div className="study-result-icon mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F1EAFB] text-[#795F9B] dark:bg-[#352B40] dark:text-[#DFCAF4]">
							<CheckCircle2 size={34} />
						</div>

						<div className="mt-5 text-center">
							<h1 className="text-2xl font-bold text-[#6F527F] dark:text-[#DFCAF4] sm:text-3xl">
								Study session completed
							</h1>
							<p className="mt-2 text-sm text-[#887B91] dark:text-[#B8A8C6]">
								You have reviewed all {summary.total_cards} cards.
							</p>
						</div>

						<div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
							<div className="study-stat-card rounded-xl bg-[#FAF7FF] p-4 text-center dark:bg-[#211B2A]">
								<p className="text-2xl font-bold text-[#795F9B] dark:text-[#D9C3EC]">
									{summary.score}%
								</p>
								<p className="mt-1 text-xs text-[#887B91] dark:text-[#B8A8C6]">
									Score
								</p>
							</div>

							<div className="study-stat-card rounded-xl bg-[#FAF7FF] p-4 text-center dark:bg-[#211B2A]">
								<p className="text-2xl font-bold text-[#795F9B] dark:text-[#D9C3EC]">
									{summary.accuracy}%
								</p>
								<p className="mt-1 text-xs text-[#887B91] dark:text-[#B8A8C6]">
									Accuracy
								</p>
							</div>

							<div className="study-stat-card rounded-xl bg-[#F1FAF5] p-4 text-center dark:bg-[#243A30]">
								<p className="text-2xl font-bold text-[#4C916B] dark:text-[#9DD5B2]">
									{summary.correct_answers}
								</p>
								<p className="mt-1 text-xs text-[#887B91] dark:text-[#B8A8C6]">
									Correct
								</p>
							</div>

							<div className="study-stat-card rounded-xl bg-[#FFF5F7] p-4 text-center dark:bg-[#3B2633]">
								<p className="text-2xl font-bold text-[#A95F7D] dark:text-[#F0B6C7]">
									{summary.incorrect_answers}
								</p>
								<p className="mt-1 text-xs text-[#887B91] dark:text-[#B8A8C6]">
									Incorrect
								</p>
							</div>
						</div>

						<div className="mt-5 flex items-center justify-center gap-2 text-sm text-[#887B91] dark:text-[#B8A8C6]">
							<Clock3 size={16} />
							{Math.floor(summary.duration_seconds / 60)}m{" "}
							{summary.duration_seconds % 60}s
						</div>

						{plantReward && (
							<div className="mt-6 rounded-2xl border border-[#C8E4D5] bg-[#F1FAF5] p-5 text-center dark:border-[#426B54] dark:bg-[#243A30]">
								<div className="flex items-center justify-center gap-4">
									<div className="relative flex h-16 w-16 items-center justify-center">
										<Sprout
											size={46}
											className="animate-bounce text-[#4C916B] dark:text-[#9DD5B2]"
										/>

										<Droplets
											size={19}
											className="absolute -right-1 top-0 animate-pulse text-[#62A9D5]"
										/>
									</div>

									<div className="text-left">
										{plantReward.growth_awarded > 0 ? (
											<>
												<p className="text-xl font-bold text-[#4C916B] dark:text-[#9DD5B2]">
													+{Number(plantReward.growth_awarded).toFixed(2)}{" "}
													Growth Points
												</p>

												<p className="mt-1 text-xs text-[#668C75] dark:text-[#B1D8BF]">
													Your plant received growth from this study session.
												</p>
											</>
										) : (
											<>
												<p className="text-base font-bold text-[#668C75] dark:text-[#B1D8BF]">
													No Growth Points awarded
												</p>

												<p className="mt-1 text-xs text-[#668C75] dark:text-[#B1D8BF]">
													Your daily growth limit has been reached.
												</p>
											</>
										)}
									</div>
								</div>
							</div>
						)}

						<div className="mt-8 flex flex-col gap-3 sm:flex-row">
							<button
								type="button"
								onClick={startStudySession}
								disabled={submitting}
								className="study-primary-button inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#795F9B] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#684D89] disabled:opacity-50"
							>
								<RotateCcw size={17} />
								Study again
							</button>

							<button
								type="button"
								onClick={() => router.push("/dashboard")}
								className="study-back-button flex-1 rounded-xl border border-[#E7DDF0] bg-white px-5 py-3 text-sm font-semibold text-[#795F9B] transition hover:bg-[#FAF7FF] dark:border-[#51405F] dark:bg-[#241E2D] dark:text-[#DFCAF1] dark:hover:bg-[#352B40]"
							>
								Back to dashboard
							</button>
						</div>
					</section>
				)}
			</div>
			{leaveModalOpen && (
				<div
					className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 px-4 py-6 backdrop-blur-sm"
					onClick={() => setLeaveModalOpen(false)}
				>
					<div
						role="alertdialog"
						aria-modal="true"
						aria-labelledby="leave-session-title"
						aria-describedby="leave-session-description"
						onClick={(event) => event.stopPropagation()}
						className="w-full max-w-md rounded-2xl border border-[#E7DDF0] bg-white p-6 shadow-2xl dark:border-[#51405F] dark:bg-[#241E2D] sm:p-7"
					>
						<div className="flex items-start gap-4">
							<div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FFF5F7] text-[#A95F7D] dark:bg-[#3B2633] dark:text-[#F0B6C7]">
								<Clock3 size={24} />
							</div>

							<div className="min-w-0 flex-1">
								<h2
									id="leave-session-title"
									className="text-lg font-bold text-[#6F527F] dark:text-[#DFCAF4]"
								>
									Leave study session?
								</h2>

								<p
									id="leave-session-description"
									className="mt-2 text-sm leading-relaxed text-[#887B91] dark:text-[#B8A8C6]"
								>
									Are you sure you want to leave? Your current session will
									remain incomplete.
								</p>
							</div>

							<button
								type="button"
								onClick={() => setLeaveModalOpen(false)}
								aria-label="Close confirmation"
								className="rounded-lg p-1.5 text-[#887B91] transition hover:bg-[#F1EAFB] hover:text-[#6F527F] dark:text-[#B8A8C6] dark:hover:bg-[#352B40] dark:hover:text-[#DFCAF4]"
							>
								<X size={19} />
							</button>
						</div>

						<div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
							<button
								type="button"
								onClick={() => setLeaveModalOpen(false)}
								className="rounded-xl border border-[#E7DDF0] bg-white px-5 py-3 text-sm font-semibold text-[#795F9B] transition hover:bg-[#F8F3FC] dark:border-[#51405F] dark:bg-[#2B2335] dark:text-[#DFCAF1] dark:hover:bg-[#352B40]"
							>
								Stay in session
							</button>

							<button
								type="button"
								onClick={confirmLeaveSession}
								className="rounded-xl bg-[#A95F7D] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#914B69] dark:bg-[#A95F7D] dark:hover:bg-[#914B69]"
							>
								Leave session
							</button>
						</div>
					</div>
				</div>
			)}
		</main>
	);
}
