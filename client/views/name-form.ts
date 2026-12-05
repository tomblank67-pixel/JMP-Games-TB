/** Formular „Wie heißt du?“ – Name wird im Browser gespeichert. */
import { MAX_NAME_LENGTH } from "../../shared/protocol";
import { h } from "../dom";
import { getName, setName } from "../storage";

export function nameForm(onDone: (name: string) => void, submitLabel = "Weiter"): HTMLElement {
  const input = h("input", {
    class: "input",
    type: "text",
    name: "name",
    placeholder: "Dein Name",
    maxlength: MAX_NAME_LENGTH,
    autocomplete: "nickname",
    enterkeyhint: "done",
    required: true,
    value: getName(),
  });
  const form = h(
    "form",
    {
      class: "card stack",
      onsubmit: (e: Event) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) return input.focus();
        setName(name);
        onDone(getName());
      },
    },
    h("label", { class: "label", for: "name" }, "Wie heißt du?"),
    input,
    h("button", { class: "btn btn-primary", type: "submit" }, submitLabel),
  );
  input.id = "name";
  queueMicrotask(() => input.focus());
  return form;
}
