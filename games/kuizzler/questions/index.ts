/**
 * Fragenkatalog (NUR Server!) – enthält die Lösungen.
 * Darf niemals von client.ts importiert werden.
 */
import type { RawQuestion } from "../rules";
import base from "./base";
import geo from "./geo";
import hist from "./hist";
import sci from "./sci";
import nature from "./nature";
import culture from "./culture";
import sport from "./sport";
import food from "./food";
import space from "./space";
import body from "./body";
import lit from "./lit";

export const RAW_QUESTIONS: RawQuestion[] = [
  ...base,
  ...geo,
  ...hist,
  ...sci,
  ...nature,
  ...culture,
  ...sport,
  ...food,
  ...space,
  ...body,
  ...lit,
];
