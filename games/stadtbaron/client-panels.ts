/**
 * Stadtbaron – UI-Bausteine außerhalb des Bretts: Tisch decken, Aktionsleiste,
 * Spieler-Dashboard, Besitzrechtskarte, Verwalten, Handelsfenster, Chronik.
 * Reine Anzeige + Züge schicken; alle Regeln prüft der Server (rules.ts nur zum Freischalten).
 */
import { h } from "../../client/dom";
import type { PublicPlayer } from "../../shared/protocol";
import { CLUB_RENT, FIELDS, GROUP_ORDER, GROUPS, JAIL_FINE, TOKENS } from "./board";
import {
  actor,
  buildError,
  buildSite,
  euro,
  fieldsOf,
  liquidValue,
  managerSeat,
  mortgageError,
  mortgageValue,
  rentFor,
  sellError,
  tradeable,
  unmortgageCost,
  type Seat,
  type TradeSide,
} from "./rules";
import type { Move, View } from "./server";
import { bandColor, seatColor, tokenIcon } from "./client-board";
import { k } from "./client-style";

export interface UiCtx {
  view: View;
  you: string;
  players: PublicPlayer[];
  send(m: Move): void;
  openDeed(i: number): void;
  openManage(): void;
  openTrade(): void;
}

/** Steuert dieses Gerät den Platz (und spielt dort kein Bot)? */
export const isMine = (v: View, you: string, seat: number) => {
  const s = v.seats[seat];
  return !!s && s.ctrl === you && !s.bot;
};

const btn = (label: string, onclick: () => void, cls = "btn", disabled = false, title?: string) =>
  h("button", { class: cls, type: "button", disabled, onclick, title }, label);

const seatStyle = (seat: number) => `--seat:${seatColor(seat)}`;
const fname = (i: number) => FIELDS[i]!.name;

function seatLabel(v: View, s: Seat): string {
  if (s.kind === "bot") return `KI · ${s.style < 0.35 ? "Sparfuchs" : s.style > 0.65 ? "Zocker" : "ausgeglichen"}`;
  if (s.bot) return "🤖 Bot spielt";
  if (s.kind === "local") {
    const owner = v.seats.find((o) => o.kind === "player" && o.ctrl === s.ctrl);
    return `📱 Pass & Play${owner ? ` bei ${owner.name}` : ""}`;
  }
  return "Gerät";
}

// ------------------------------------------------------------------ Tisch decken

export function setupPanel(c: UiCtx, picker: { seat: number | null }, rerender: () => void): HTMLElement {
  const v = c.view;
  const isHost = v.host === c.you;
  const canEdit = (s: Seat) => s.ctrl === c.you || (s.kind === "bot" && isHost);
  const used = new Set(v.seats.map((s) => s.token));

  const seats = v.seats.map((s) => {
    const editable = canEdit(s);
    const row = h(
      "div",
      { class: k("seat"), style: seatStyle(s.id) },
      h(
        "button",
        {
          class: k("seat-tok"),
          type: "button",
          disabled: !editable,
          "aria-label": `Figur von ${s.name} wählen`,
          onclick: () => {
            picker.seat = picker.seat === s.id ? null : s.id;
            rerender();
          },
        },
        tokenIcon(s.token),
      ),
      h(
        "div",
        { style: "min-width:0" },
        editable && s.kind !== "player"
          ? h("input", {
              class: "input",
              value: s.name,
              maxlength: "16",
              "data-seat": String(s.id),
              "aria-label": "Name",
              onchange: (e: Event) => c.send({ type: "rename", seat: s.id, name: (e.target as HTMLInputElement).value }),
            })
          : h("strong", null, s.name, s.ctrl === c.you && s.kind === "player" ? " (du)" : ""),
        h("div", { class: "muted small" }, seatLabel(v, s), s.ctrl && s.ctrl === v.host && s.kind === "player" ? " · Host" : ""),
      ),
      s.kind !== "player" && (isHost || s.ctrl === c.you)
        ? h(
            "button",
            { class: "icon-btn small", type: "button", "aria-label": `${s.name} entfernen`, onclick: () => c.send({ type: "removeSeat", seat: s.id }) },
            "✕",
          )
        : h("span"),
    );
    if (picker.seat === s.id && editable) {
      row.append(
        h(
          "div",
          { class: k("tokpick") },
          TOKENS.map((t) =>
            h(
              "button",
              {
                type: "button",
                class: t.id === s.token ? "on" : "",
                disabled: used.has(t.id) && t.id !== s.token,
                title: t.name,
                "aria-label": t.name,
                onclick: () => {
                  picker.seat = null;
                  c.send({ type: "token", seat: s.id, token: t.id });
                },
              },
              t.icon,
            ),
          ),
        ),
      );
    }
    return row;
  });

  const o = v.options;
  const sw = (on: boolean, key: "auction" | "jackpot" | "buildOnSite") =>
    h("button", {
      class: `${k("switch")}${on ? " on" : ""}`,
      type: "button",
      role: "switch",
      "aria-checked": String(on),
      disabled: !isHost,
      onclick: () => c.send({ type: "options", options: { [key]: !on } }),
    });
  const select = (value: number, opts: [number, string][], key: "maxRounds" | "startCash") =>
    h(
      "select",
      {
        disabled: !isHost,
        onchange: (e: Event) => c.send({ type: "options", options: { [key]: Number((e.target as HTMLSelectElement).value) } }),
      },
      opts.map(([val, label]) => h("option", { value: String(val), selected: val === value }, label)),
    );

  const full = v.seats.length >= 6;
  return h(
    "div",
    { class: "stack" },
    h(
      "section",
      { class: "card stack" },
      h("h2", { class: "h2" }, "🎩 Tisch decken"),
      h("p", { class: "muted small" }, "Tippe auf deine Figur, um sie zu wechseln. 🤖 Bots spielen mit, 📱 Pass & Play = mehrere Spieler teilen sich ein Handy."),
      seats,
      h(
        "div",
        { class: k("btns") },
        isHost ? btn("＋ 🤖 Bot", () => c.send({ type: "addSeat", bot: true }), "btn", full) : null,
        btn("＋ 📱 Mitspieler hier", () => c.send({ type: "addSeat", bot: false }), "btn", full),
      ),
      full ? h("p", { class: "muted small" }, "Der Tisch ist voll (6 Plätze).") : null,
    ),
    h(
      "section",
      { class: "card stack" },
      h("h2", { class: "h2" }, "⚙️ Spielregeln", isHost ? "" : " (stellt der Host ein)"),
      h("div", { class: k("opt") }, h("span", null, "🔨 Versteigern, wenn jemand nicht kauft"), sw(o.auction, "auction")),
      h("div", { class: k("opt") }, h("span", null, "🛶 Frei-Parken-Topf (Steuern & Strafen)"), sw(o.jackpot, "jackpot")),
      h(
        "div",
        { class: k("opt") },
        h("span", null, "📍 Nur bauen, wo du stehst", h("span", { class: "muted small", style: "display:block" }, "Häuser nur auf der Straße, auf der deine Figur steht – langsameres Spiel")),
        sw(!!o.buildOnSite, "buildOnSite"),
      ),
      h(
        "div",
        { class: k("opt") },
        h("span", null, "💶 Startgeld"),
        select(o.startCash, [[1000, "1.000 €"], [1500, "1.500 €"], [2000, "2.000 €"], [2500, "2.500 €"]], "startCash"),
      ),
      h(
        "div",
        { class: k("opt") },
        h("span", null, "⏱️ Spieldauer"),
        select(o.maxRounds, [[0, "bis zur Pleite"], [15, "15 Runden"], [25, "25 Runden"], [40, "40 Runden"]], "maxRounds"),
      ),
    ),
    isHost
      ? btn(v.seats.length >= 2 ? "🎲 Los geht's!" : "Mindestens 2 Spieler", () => c.send({ type: "begin" }), "btn btn-primary btn-lg", v.seats.length < 2)
      : h("p", { class: "muted center" }, "Warte, bis der Host loslegt …"),
  );
}

// ------------------------------------------------------------------ Aktionsleiste

export function actionPanel(c: UiCtx, bidInput: { value: string }): HTMLElement {
  const v = c.view;
  const a = actor(v);
  const card = h("section", { class: `card stack ${k("actions")}` });
  if (!a) return card;
  const seat = v.seats[a.seat]!;
  const mine = isMine(v, c.you, a.seat);
  card.style.setProperty("--seat", seatColor(a.seat));
  if (mine) card.classList.add("mine");
  const multi = v.seats.filter((s) => s.ctrl === c.you && !s.bot).length > 1;
  const who = mine ? (multi ? `${seat.name}, du bist dran!` : "Du bist dran!") : `${seat.name} ist dran`;

  const head = (title: string, sub: string) =>
    h(
      "div",
      { class: k("act-head") },
      h("div", { class: k("act-token") }, tokenIcon(seat.token)),
      h("div", { style: "min-width:0" }, h("div", { class: k("act-title") }, title), h("div", { class: k("act-sub") }, sub)),
    );
  const timer = (deadline: number, total: number) =>
    h("div", { class: k("timer"), "data-deadline": String(deadline), "data-total": String(total) });
  const tools = (allowTrade: boolean) =>
    h(
      "div",
      { class: k("btns") },
      btn("🏗️ Verwalten", c.openManage, "btn"),
      btn("🤝 Handeln", c.openTrade, "btn", !allowTrade),
    );

  switch (a.kind) {
    case "debt": {
      const d = v.debts[0]!;
      const liquid = liquidValue(seat, v.props);
      card.append(
        head(mine ? `${who} Zahltag 😬` : `${seat.name} muss zahlen`, `${euro(d.amount)} für ${d.reason} · Bargeld ${euro(seat.cash)}`),
      );
      if (mine) {
        card.append(
          h(
            "p",
            { class: "small" },
            liquid >= d.amount
              ? "Beleihe Grundstücke oder verkaufe Häuser – sobald genug Geld da ist, wird automatisch bezahlt."
              : `Selbst mit allem kommst du nur auf ${euro(liquid)}. Zeit für die Pleite …`,
          ),
          h(
            "div",
            { class: k("btns") },
            btn("🏦 Geld beschaffen", c.openManage, liquid >= d.amount ? "btn btn-primary wide" : "btn"),
            btn("💥 Pleite erklären", () => confirm("Wirklich Pleite erklären? Du scheidest aus.") && c.send({ type: "bankrupt" }), liquid >= d.amount ? "btn btn-ghost wide" : "btn btn-primary"),
          ),
        );
      }
      return card;
    }
    case "trade": {
      const t = v.trade!;
      const from = v.seats[t.from]!;
      card.append(
        head(mine ? `${from.name} will mit dir handeln` : `${from.name} ↔ ${seat.name}: Handel`, mine ? "Was sagst du?" : "Warte auf Antwort …"),
        h(
          "div",
          { class: k("offer") },
          h("div", null, h("div", { class: "label" }, `${from.name} gibt`), sideText(t.give)),
          h("div", null, h("div", { class: "label" }, `${from.name} will`), sideText(t.get)),
        ),
        timer(t.deadline, 60_000),
      );
      if (mine)
        card.append(
          h(
            "div",
            { class: k("btns") },
            btn("✅ Annehmen", () => c.send({ type: "respond", accept: true }), "btn btn-primary"),
            btn("❌ Ablehnen", () => c.send({ type: "respond", accept: false }), "btn"),
          ),
        );
      else if (isMine(v, c.you, t.from)) card.append(btn("↩️ Angebot zurückziehen", () => c.send({ type: "cancelTrade" }), "btn btn-ghost"));
      return card;
    }
    case "auction": {
      const au = v.auction!;
      const high = au.highSeat >= 0 ? `${euro(au.high)} von ${v.seats[au.highSeat]!.name}` : "noch kein Gebot";
      card.append(
        head(`🔨 Versteigerung: ${fname(au.field)}`, `Höchstgebot: ${high} · ${mine ? who : `${seat.name} überlegt …`}`),
        miniDeed(c, au.field),
        timer(au.deadline, 20_000),
      );
      if (mine) {
        const steps = [10, 50, 100].map((s) => au.high + s).filter((x) => x <= seat.cash);
        const input = h("input", {
          class: "input",
          type: "number",
          inputmode: "numeric",
          min: String(au.high + 1),
          max: String(seat.cash),
          step: "10",
          placeholder: `Gebot (max. ${euro(seat.cash)})`,
          value: bidInput.value,
          oninput: (e: Event) => (bidInput.value = (e.target as HTMLInputElement).value),
        });
        card.append(
          h(
            "div",
            { class: k("btns") },
            steps.map((amount) => btn(`${euro(amount)}`, () => c.send({ type: "bid", amount }), "btn")),
            btn("🙅 Passen", () => c.send({ type: "pass" }), "btn btn-ghost"),
          ),
          h(
            "div",
            { class: k("bidrow") },
            input,
            btn("Bieten", () => {
              const amount = Math.floor(Number(bidInput.value));
              if (amount > 0) c.send({ type: "bid", amount });
              bidInput.value = "";
            }, "btn btn-primary"),
          ),
        );
      }
      return card;
    }
    case "buy": {
      const f = FIELDS[seat.pos]!;
      card.append(head(mine ? `${who} ${f.name} kaufen?` : `${seat.name} überlegt …`, `${f.name} kostet ${euro(f.price!)}`), miniDeed(c, f.i));
      if (mine) {
        const short = seat.cash < f.price!;
        card.append(
          h(
            "div",
            { class: k("btns") },
            btn(`🏠 Kaufen · ${euro(f.price!)}`, () => c.send({ type: "buy" }), "btn btn-primary", short),
            btn(v.options.auction ? "🔨 Versteigern" : "Nicht kaufen", () => c.send({ type: "decline" }), "btn"),
            short ? btn("🏦 Geld beschaffen", c.openManage, "btn btn-ghost wide") : null,
          ),
        );
      }
      return card;
    }
    case "turn": {
      const field = FIELDS[seat.pos]!;
      // „Nur bauen, wo du stehst“: Abkürzung zum Bauen auf dem eigenen Feld
      const here =
        v.options.buildOnSite && !seat.inJail && !buildError(v.props, seat.id, seat.pos, seat.pos)
          ? btn(
              `${v.props[seat.pos]!.houses === 4 ? "🏨 Hotel" : "🏠 Haus"} auf ${field.name} · ${euro(field.house!)}`,
              () => c.send({ type: "build", field: seat.pos }),
              "btn",
              seat.cash < field.house!,
            )
          : null;
      if (!mine) {
        card.append(
          head(who, v.stage === "roll" ? (seat.inJail ? "sitzt in der Zelle 🔒" : "würfelt gleich …") : `steht auf ${field.name}`),
        );
        return card;
      }
      if (v.stage === "roll") {
        if (seat.inJail) {
          card.append(
            head(`${who} 🔒 In der Zelle`, `Versuch ${seat.jailTries + 1}/3 · Pasch würfeln, zahlen oder Karte einsetzen`),
            h(
              "div",
              { class: k("btns") },
              btn("🎲 Pasch versuchen", () => c.send({ type: "roll" }), `btn btn-primary wide ${k("roll")}`),
              btn(`💸 ${euro(JAIL_FINE)} Kaution`, () => c.send({ type: "jailPay" }), "btn", seat.cash < JAIL_FINE),
              btn(`🎫 Karte (${seat.jailCards.length})`, () => c.send({ type: "jailCard" }), "btn", !seat.jailCards.length),
            ),
            tools(true),
          );
        } else {
          card.append(
            head(who, v.doubles > 0 ? "Pasch! Du darfst nochmal würfeln 🎉" : `Du stehst auf ${field.name}`),
            btn(v.doubles > 0 ? "🎲 Nochmal würfeln" : "🎲 Würfeln", () => c.send({ type: "roll" }), `btn btn-primary btn-lg ${k("roll")}`),
            ...(here ? [here] : []),
            tools(true),
          );
        }
      } else {
        card.append(
          head(who, `Du stehst auf ${field.name}. Bauen, handeln – oder weiter.`),
          ...(here ? [here] : []),
          btn("✅ Zug beenden", () => c.send({ type: "endTurn" }), "btn btn-primary btn-lg"),
          tools(true),
        );
      }
      return card;
    }
  }
}

function sideText(t: TradeSide): HTMLElement {
  const items: (HTMLElement | string)[] = t.fields.map((f) =>
    h("div", { style: `display:flex;gap:6px;align-items:center` }, h("i", { style: `width:8px;height:14px;border-radius:2px;background:${bandColor(f)}` }), fname(f)),
  );
  if (t.cash) items.push(h("div", null, `💶 ${euro(t.cash)}`));
  if (t.cards) items.push(h("div", null, `🎫 ${t.cards}× Zellen-Karte`));
  return h("div", { class: "stack", style: "gap:2px" }, items.length ? items : [h("div", { class: "muted" }, "nichts")]);
}

function miniDeed(c: UiCtx, i: number): HTMLElement {
  const f = FIELDS[i]!;
  const rent =
    f.kind === "street" ? `Miete ab ${euro(f.rent![0])}` : f.kind === "club" ? "Abgabe 25–200 €" : "Würfel × 4 bzw. × 10";
  return h(
    "div",
    { class: k("mini-deed"), style: `--band:${bandColor(i)}`, onclick: () => c.openDeed(i), role: "button" },
    h("i"),
    h("span", { style: "font-size:1.4rem" }, f.icon),
    h("b", null, f.name, h("div", { class: "muted small", style: "font-weight:500" }, rent)),
    h("span", { class: "muted small" }, "Details ›"),
  );
}

// ------------------------------------------------------------------ Spieler

export function playersPanel(c: UiCtx, onCash: (seat: number, el: HTMLElement) => void): HTMLElement {
  const v = c.view;
  const a = actor(v);
  const isHost = v.host === c.you;
  const connected = (id: string | null) => !id || c.players.find((p) => p.id === id)?.connected !== false;
  return h(
    "div",
    { class: k("players") },
    v.seats.map((s) => {
      const fields = fieldsOf(v.props, s.id);
      const chips: HTMLElement[] = [];
      let lastGroup = "";
      for (const i of fields) {
        const g = FIELDS[i]!.group ?? FIELDS[i]!.kind;
        if (lastGroup && g !== lastGroup) chips.push(h("span", { class: k("deed-gap") }));
        lastGroup = g;
        const p = v.props[i]!;
        chips.push(
          h("button", {
            class: `${k("deed-chip")}${p.mortgaged ? " mortgaged" : ""}`,
            type: "button",
            style: `--band:${bandColor(i)}`,
            title: FIELDS[i]!.name,
            "aria-label": FIELDS[i]!.name,
            "data-h": p.houses === 5 ? "H" : p.houses > 0 ? String(p.houses) : undefined,
            onclick: () => c.openDeed(i),
          }),
        );
      }
      const cash = h("div", { class: k("pl-cash") }, euro(s.cash));
      onCash(s.id, cash);
      const offline = s.kind === "player" && !s.bot && !connected(s.ctrl);
      const tags = h(
        "div",
        { class: k("pl-tags") },
        s.inJail ? h("span", { class: "badge" }, "🔒 Zelle") : null,
        s.jailCards.length ? h("span", { class: "badge" }, `🎫 ${s.jailCards.length}`) : null,
        s.bot ? h("span", { class: "badge" }, "🤖 Bot") : null,
        s.kind === "local" ? h("span", { class: "badge" }, "📱") : null,
        offline ? h("span", { class: "badge" }, "offline") : null,
        s.out ? h("span", { class: "badge" }, "💥 pleite") : null,
      );
      const card = h(
        "div",
        { class: `${k("pl")}${a?.seat === s.id ? " turn" : ""}${s.out ? " out" : ""}`, style: seatStyle(s.id) },
        h(
          "div",
          { class: k("pl-head") },
          h("div", { class: k("pl-tok") }, tokenIcon(s.token)),
          h("div", { class: k("pl-name") }, s.name, s.ctrl === c.you && !s.bot ? " (du)" : "", h("small", null, s.out ? "ausgeschieden" : FIELDS[s.pos]!.name)),
        ),
        cash,
        h("div", { class: k("deeds") }, chips.length ? chips : h("span", { class: "muted small" }, "noch nichts")),
        tags,
      );
      if (!s.out && v.phase === "play") {
        if (!s.bot && (isHost || s.ctrl === c.you) && (offline || s.ctrl === c.you))
          card.append(btn(s.ctrl === c.you ? "🤖 Bot übernimmt" : "🤖 Bot einsetzen", () => c.send({ type: "botify", seat: s.id }), `btn btn-ghost ${k("pl-act")}`));
        if (s.bot && s.kind !== "bot" && (s.home === c.you || isHost))
          card.append(btn("🙋 Selbst spielen", () => c.send({ type: "reclaim", seat: s.id }), `btn ${k("pl-act")}`));
      }
      return card;
    }),
  );
}

// ------------------------------------------------------------------ Besitzrechtskarte

export function deedCard(c: UiCtx, i: number): HTMLElement {
  const v = c.view;
  const f = FIELDS[i]!;
  const p = v.props[i];
  const rows: HTMLElement[] = [];
  const row = (l: string, r: string, cls = "") => h("div", { class: `${k("row")} ${cls}` }, h("span", null, l), h("span", null, r));
  const cur = p && p.owner >= 0 ? p.houses : -1;
  const full = p && p.owner >= 0 && f.group ? GROUPS[f.group].fields.every((x) => v.props[x]!.owner === p.owner) : false;

  if (f.kind === "street") {
    const r = f.rent!;
    rows.push(
      row("Miete", euro(r[0]), cur === 0 && !full ? "hl" : ""),
      row("Komplette Farbgruppe", euro(r[0] * 2), cur === 0 && full ? "hl" : ""),
      ...[1, 2, 3, 4].map((n) => row(`mit ${n} ${n === 1 ? "Haus" : "Häusern"} 🏠`, euro(r[n]!), cur === n ? "hl" : "")),
      row("mit Hotel 🏨", euro(r[5]), cur === 5 ? "hl" : ""),
      row("Haus / Hotel kostet", euro(f.house!), "sep"),
      row("Hypothekenwert", euro(mortgageValue(i))),
      row("Auslösen kostet", euro(unmortgageCost(i))),
    );
  } else if (f.kind === "club") {
    const n = p && p.owner >= 0 ? v.props.filter((x, j) => x && x.owner === p.owner && FIELDS[j]!.kind === "club").length : 0;
    rows.push(
      ...[1, 2, 3, 4].map((m) => row(`Mitgliedsbeitrag bei ${m} Club${m > 1 ? "s" : ""} 🍸`, euro(CLUB_RENT[m]!), n === m ? "hl" : "")),
      row("Hypothekenwert", euro(mortgageValue(i)), "sep"),
    );
  } else if (f.kind === "power") {
    const n = p && p.owner >= 0 ? v.props.filter((x, j) => x && x.owner === p.owner && FIELDS[j]!.kind === "power").length : 0;
    rows.push(
      row("Ein Kraftwerk", "Augen × 4", n === 1 ? "hl" : ""),
      row("Beide Kraftwerke", "Augen × 10", n === 2 ? "hl" : ""),
      row("Hypothekenwert", euro(mortgageValue(i)), "sep"),
    );
  } else {
    const info: Record<string, string> = {
      go: "Jedes Mal, wenn du über LOS ziehst oder darauf landest, kassierst du 200 €.",
      jail: "Nur zu Besuch – oder in der Ausnüchterungszelle. Raus per Pasch (3 Versuche), 50 € Kaution oder Karte.",
      parking: "Einfach chillen am Teich." + (v.options.jackpot ? ` Wer hier landet, räumt den Topf ab (aktuell ${euro(v.pot)}).` : ""),
      gotojail: "Ab in die Ausnüchterungszelle! Du ziehst nicht über LOS und kassierst nichts.",
      ereignis: "Zieh eine Ereigniskarte – Glück oder Pech am Ort des Geschehens.",
      gemeinschaft: "Zieh eine Gemeinschaftskarte – die Stadt hat was für dich (oder will was).",
      tax: `Zahle ${euro(f.tax ?? 0)}${v.options.jackpot ? " in den Frei-Parken-Topf" : " an die Bank"}.`,
    };
    rows.push(h("p", { class: "small" }, info[f.kind] ?? ""));
  }

  const owner = p && p.owner >= 0 ? v.seats[p.owner]! : null;
  const ownerLine = p
    ? h(
        "div",
        { class: k("deed-owner") },
        owner
          ? [h("span", null, tokenIcon(owner.token)), `gehört ${owner.name}`, p.mortgaged ? " · 🏦 beliehen" : "", f.kind !== "power" && p.owner >= 0 && !p.mortgaged ? ` · Miete jetzt ${euro(rentFor(v.props, i, 7))}` : ""]
          : "🏦 gehört noch der Bank",
      )
    : null;

  const mgr = managerSeat(v);
  const canManage = p && owner && mgr === owner.id && isMine(v, c.you, owner.id);
  return h(
    "div",
    { class: k("deedcard") },
    h(
      "div",
      { class: k("deed-head"), style: `--band:${f.price ? bandColor(i) : "var(--surface-2)"}` },
      h("div", { class: "label" }, f.price ? (f.kind === "club" ? "Social Club" : f.kind === "power" ? "Kraftwerk" : "Besitzrechtskarte") : "Feld"),
      h("div", { class: k("deed-icon") }, f.icon),
      h("div", { class: k("deed-title") }, f.full),
      f.price ? h("div", { class: "small", style: "font-weight:700" }, `Kaufpreis ${euro(f.price)}`) : null,
    ),
    h("div", { class: k("deed-body") }, rows),
    ownerLine,
    canManage ? manageButtons(c, i, owner!) : null,
  );
}

function manageButtons(c: UiCtx, i: number, s: Seat): HTMLElement {
  const v = c.view;
  const f = FIELDS[i]!;
  const p = v.props[i]!;
  const out: HTMLElement[] = [];
  if (f.kind === "street") {
    const be = buildError(v.props, s.id, i, buildSite(v, s.id)) ?? (s.cash < f.house! ? `Ein Gebäude kostet ${euro(f.house!)}` : null);
    out.push(btn(p.houses === 4 ? `🏨 Hotel −${euro(f.house!)}` : `🏠 Bauen −${euro(f.house!)}`, () => c.send({ type: "build", field: i }), "btn btn-primary", !!be, be ?? undefined));
    const se = sellError(v.props, s.id, i);
    out.push(btn(`🏚️ Verkaufen +${euro(Math.floor(f.house! / 2))}`, () => c.send({ type: "sell", field: i }), "btn", !!se, se ?? undefined));
  }
  if (p.mortgaged)
    out.push(btn(`🔓 Auslösen −${euro(unmortgageCost(i))}`, () => c.send({ type: "unmortgage", field: i }), "btn", s.cash < unmortgageCost(i)));
  else {
    const me = mortgageError(v.props, s.id, i);
    out.push(btn(`🏦 Beleihen +${euro(mortgageValue(i))}`, () => c.send({ type: "mortgage", field: i }), "btn", !!me, me ?? undefined));
  }
  return h("div", { class: k("deed-actions") }, out);
}

// ------------------------------------------------------------------ Verwalten

export function managePanel(c: UiCtx): HTMLElement {
  const v = c.view;
  const seat = managerSeat(v);
  if (seat === null || !isMine(v, c.you, seat)) return h("p", { class: "muted" }, "Verwalten geht nur in deinem Zug.");
  const s = v.seats[seat]!;
  const mine = fieldsOf(v.props, seat);
  const debt = v.debts[0];
  const rows: HTMLElement[] = [];
  const order = [...GROUP_ORDER, "club", "power"];
  const sorted = [...mine].sort((a, b) => order.indexOf(FIELDS[a]!.group ?? FIELDS[a]!.kind) - order.indexOf(FIELDS[b]!.group ?? FIELDS[b]!.kind) || a - b);
  for (const i of sorted) {
    const f = FIELDS[i]!;
    const p = v.props[i]!;
    const status = p.mortgaged ? "🏦 beliehen" : p.houses === 5 ? "🏨 Hotel" : p.houses ? `🏠 × ${p.houses}` : "unbebaut";
    const b: HTMLElement[] = [];
    const half = f.house ? Math.floor(f.house / 2) : 0;
    if (f.kind === "street" && !p.mortgaged) {
      const be = buildError(v.props, seat, i, buildSite(v, seat)) ?? (s.cash < f.house! ? "zu teuer" : null);
      if (!debt && p.houses < 5) b.push(btn(`${p.houses === 4 ? "🏨" : "🏠"} −${f.house} €`, () => c.send({ type: "build", field: i }), "btn", !!be, be ?? "Bauen"));
      if (p.houses > 0) b.push(btn(`🏚️ +${half} €`, () => c.send({ type: "sell", field: i }), "btn", !!sellError(v.props, seat, i), "Gebäude verkaufen"));
    }
    if (p.mortgaged) {
      if (!debt) b.push(btn(`🔓 −${unmortgageCost(i)} €`, () => c.send({ type: "unmortgage", field: i }), "btn", s.cash < unmortgageCost(i), "Hypothek auslösen"));
    } else if (p.houses === 0)
      b.push(btn(`🏦 +${mortgageValue(i)} €`, () => c.send({ type: "mortgage", field: i }), "btn", !!mortgageError(v.props, seat, i), "Beleihen"));
    rows.push(
      h(
        "div",
        { class: k("manage-row"), style: `--band:${bandColor(i)}` },
        h("i"),
        h("div", { style: "min-width:0;cursor:pointer", onclick: () => c.openDeed(i) }, h("strong", null, f.icon, " ", f.name), h("span", { class: "muted small" }, status)),
        h("div", { class: k("manage-btns") }, b),
      ),
    );
  }
  return h(
    "div",
    { class: k("sheet") },
    h("h2", { class: "h2" }, `🏗️ Besitz von ${s.name}`),
    h("p", { class: "small" }, `Bargeld: `, h("strong", null, euro(s.cash)), debt ? h("span", null, ` · offen: `, h("strong", { style: "color:var(--danger)" }, euro(debt.amount))) : null),
    h("p", { class: "muted small" }, "🏠 bauen (gleichmäßig, nur mit kompletter Farbgruppe) · 🏚️ Gebäude zum halben Preis verkaufen · 🏦 beleihen · 🔓 Hypothek auslösen (+10 %)"),
    v.options.buildOnSite
      ? h("p", { class: "small" }, `📍 Gebaut wird nur, wo deine Figur steht – gerade: `, h("strong", null, FIELDS[s.pos]!.name))
      : null,
    rows.length ? rows : h("p", { class: "muted" }, "Du besitzt noch nichts."),
  );
}

// ------------------------------------------------------------------ Handel

export interface TradeDraft {
  to: number | null;
  give: number[];
  get: number[];
  giveCash: number;
  getCash: number;
  giveCards: number;
  getCards: number;
}

export const emptyDraft = (): TradeDraft => ({ to: null, give: [], get: [], giveCash: 0, getCash: 0, giveCards: 0, getCards: 0 });

export function tradePanel(c: UiCtx, d: TradeDraft, rerender: () => void, close: () => void): HTMLElement {
  const v = c.view;
  const seat = managerSeat(v);
  if (seat === null || !isMine(v, c.you, seat) || v.debts.length || v.stage === "buy")
    return h("p", { class: "muted" }, "Handeln geht nur in deinem Zug.");
  const me = v.seats[seat]!;
  const partners = v.seats.filter((s) => !s.out && s.id !== seat);
  if (d.to !== null && !partners.some((p) => p.id === d.to)) d.to = null;
  const other = d.to !== null ? v.seats[d.to]! : null;

  const toggle = (list: number[], i: number) => {
    const at = list.indexOf(i);
    if (at >= 0) list.splice(at, 1);
    else list.push(i);
    rerender();
  };
  const fieldPick = (owner: number, chosen: number[]) =>
    h(
      "div",
      { class: k("pick") },
      fieldsOf(v.props, owner).length
        ? fieldsOf(v.props, owner).map((i) =>
            h(
              "button",
              {
                type: "button",
                class: chosen.includes(i) ? "on" : "",
                style: `--band:${bandColor(i)}`,
                disabled: !tradeable(v.props, i),
                title: tradeable(v.props, i) ? FIELDS[i]!.name : "Erst die Häuser der Gruppe verkaufen",
                onclick: () => toggle(chosen, i),
              },
              h("i"),
              FIELDS[i]!.name,
              v.props[i]!.mortgaged ? " 🏦" : "",
            ),
          )
        : h("span", { class: "muted small" }, "keine Grundstücke"),
    );
  const money = (value: number, max: number, set: (n: number) => void) =>
    h("input", {
      class: "input",
      type: "number",
      inputmode: "numeric",
      min: "0",
      max: String(max),
      step: "10",
      value: value ? String(value) : "",
      placeholder: `💶 Geld (max. ${euro(max)})`,
      onchange: (e: Event) => {
        set(Math.max(0, Math.min(max, Math.floor(Number((e.target as HTMLInputElement).value) || 0))));
        rerender();
      },
    });
  const cards = (value: number, max: number, set: (n: number) => void) =>
    max
      ? h(
          "button",
          { class: "btn", type: "button", onclick: () => (set((value + 1) % (max + 1)), rerender()) },
          `🎫 Zellen-Karten: ${value}/${max}`,
        )
      : null;

  const offerEmpty = !d.give.length && !d.get.length && !d.giveCash && !d.getCash && !d.giveCards && !d.getCards;
  return h(
    "div",
    { class: k("sheet") },
    h("h2", { class: "h2" }, "🤝 Handeln"),
    h(
      "div",
      { class: k("partner") },
      h("div", { class: "label" }, "Mit wem?"),
      h(
        "div",
        { class: k("pick") },
        partners.map((p) =>
          h(
            "button",
            {
              type: "button",
              class: d.to === p.id ? "on" : "",
              style: seatStyle(p.id),
              onclick: () => {
                if (d.to !== p.id) Object.assign(d, emptyDraft(), { to: p.id });
                rerender();
              },
            },
            h("span", null, tokenIcon(p.token)),
            p.name,
            p.bot ? " 🤖" : "",
          ),
        ),
      ),
    ),
    other
      ? h(
          "div",
          { class: k("cols") },
          h(
            "div",
            { class: k("col") },
            h("strong", null, "Du gibst"),
            fieldPick(seat, d.give),
            money(d.giveCash, me.cash, (n) => (d.giveCash = n)),
            cards(d.giveCards, me.jailCards.length, (n) => (d.giveCards = n)),
          ),
          h(
            "div",
            { class: k("col") },
            h("strong", null, `Du bekommst von ${other.name}`),
            fieldPick(other.id, d.get),
            money(d.getCash, other.cash, (n) => (d.getCash = n)),
            cards(d.getCards, other.jailCards.length, (n) => (d.getCards = n)),
          ),
        )
      : h("p", { class: "muted small" }, "Wähle zuerst einen Handelspartner."),
    other?.bot ? h("p", { class: "muted small" }, "🤖 Bots rechnen kühl: Sie geben keine Farbgruppe aus der Hand, ohne ordentlich was dafür zu bekommen.") : null,
    btn(
      "📨 Angebot senden",
      () => {
        if (d.to === null) return;
        c.send({
          type: "propose",
          to: d.to,
          give: { cash: d.giveCash, fields: d.give, cards: d.giveCards },
          get: { cash: d.getCash, fields: d.get, cards: d.getCards },
        });
        Object.assign(d, emptyDraft());
        close();
      },
      "btn btn-primary btn-lg",
      !other || offerEmpty,
    ),
  );
}

// ------------------------------------------------------------------ Chronik

export function logPanel(v: View, open: { value: boolean }): HTMLElement {
  const list = h("div", { class: k("log") }, v.log.map((l) => h("p", null, l)));
  const d = h(
    "details",
    { class: `card ${k("chron")}`, open: open.value, ontoggle: () => (open.value = d.open) },
    h("summary", null, "📜 Chronik"),
    list,
  );
  requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
  return d;
}
