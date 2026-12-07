/**
 * Kompakte Schreibweise für den Fragenkatalog.
 * M(...) = Multiple Choice, E(...) = Schätzfrage, Y(...) = Jahreszahl schätzen.
 * IDs werden pro Kategorie automatisch vergeben – neue Fragen nur ANHÄNGEN.
 */
import type { CategoryId, RawQuestion } from "../rules";

type Entry = Omit<RawQuestion, "id" | "cat">;

export const M = (text: string, correct: string, wrong: string[], fact = ""): Entry => ({
  type: "mc",
  text,
  correct,
  wrong,
  fact,
});

export const E = (
  text: string,
  answer: number,
  unit: string,
  min: number,
  max: number,
  step: number,
  tolerance: number,
  fact = "",
  isYear = false,
): Entry => ({ type: "est", text, answer, unit, min, max, step, tolerance, fact, ...(isYear ? { isYear: true } : {}) });

export const Y = (text: string, year: number, min: number, max: number, tolerance: number, fact = ""): Entry =>
  E(text, year, "", min, max, 1, tolerance, fact, true);

export const defineCategory = (cat: CategoryId, prefix: string, list: Entry[]): RawQuestion[] =>
  list.map((q, i) => ({ ...q, cat, id: `${prefix}${String(i + 1).padStart(3, "0")}` }));
