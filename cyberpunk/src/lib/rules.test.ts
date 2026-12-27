import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Card } from "./types";
import { RULINGS, STEPS, findCards, flow, guessScene, isQuestion, judge, moments, related, type StepId } from "./rules";

const all: Card[] = JSON.parse(readFileSync(new URL("../../public/data/catalog.json", import.meta.url), "utf8")).cards;
const card = (id: string) => all.find((c) => c.id === id)!;
const ids = (q: string) => findCards(q, all).cards.map((c) => c.id);
const steps = (id: string) => moments(card(id)).map((m) => m.steps);
const ASK = "Player attacks rival gigs while equipped with zeta tech faceplate and gorilla arms. Can the attacking player adjust a gig with zeta tech before triggering gorilla arms";
const verdict = (q: string) => { const f = findCards(q, all).cards; return judge(q, f, guessScene(q, f)); };

describe("finding cards in a question", () => {
  it("reads the Faceplate question as typed", () => expect(ids(ASK)).toEqual(["zetatech-faceplate", "gorilla-arms"]));
  it("handles typos, one telling word and full names", () => {
    expect(ids("does gorila arms work with sandevistan")).toEqual(["gorilla-arms", "sandevistan"]);
    expect(ids("what if I play Floor It during an attack")).toEqual(["floor-it"]);
    expect(ids("mantis blades on corpo security")).toEqual(["mantis-blades", "corpo-security"]);
  });
  it("asks which one when a character has several cards", () => {
    const f = findCards("can Goro Takemura block twice", all);
    expect(f.cards).toEqual([]);
    expect(f.unsure[0].options.length).toBe(3);
    expect(ids("can Goro Takemura Hands Unclean block")).toEqual(["goro-takemura-hands-unclean"]);
  });
  it("doesn't see cards in ordinary questions", () => {
    for (const r of RULINGS) expect([r.q, ...ids(r.q)]).toEqual([r.q]);
    for (const q of ["how many gigs do I steal with 10 power", "can I control two units", "what happens at the end of my turn", "break down turn order"]) expect(ids(q)).toEqual([]);
  });
});

describe("when effects happen", () => {
  const cases: [string, StepId[][]][] = [
    ["zetatech-faceplate", [["spend"]]], ["gorilla-arms", [["stolen"]]], ["netwatch-netdriver", [["spend"]]],
    ["sandevistan", [["end"]]], ["dying-night-v-s-pistol", [["spend"], ["end"]]], ["floor-it", [["play", "react"]]],
    ["dexter-deshawn-one-last-chance", [["play", "spend"], ["defeated"]]], ["satori-sword-of-saburo", [["won"]]],
    ["riot-shield", [["block"], ["solo"]]], ["mox-inciters", [["play"], ["block"]]], ["deadman-transmitter", [["defeated"]]],
    ["industrial-assembly", [["play"]]], ["rita-wheeler-no-stupid-questions", [["block"], ["spend"]]], ["6th-street-recruits", [["stolen"]]],
    ["goro-takemura-vengeful-bodyguard", [["ability", "react"], ["block"]]], ["yorinobu-arasaka-embracing-destruction", [["spend"]]], ["hanako-arasaka-daughter-of-the-emperor", [["ability"], ["start"]]],
    ["wraith-marauders", [["stolen"]]], ["maelstrom-zealots", [["won"]]], ["delamain-cab", [["end"]]],
    ["alt-cunningham-mother-of-daemons", [["spend"], ["steal"]]], ["overwatch-panam-s-gift", [["ability", "react"]]],
  ];
  it.each(cases)("%s", (id, want) => expect(steps(id)).toEqual(want));
  it("every bracketed trigger lands somewhere", () => {
    const lost = all.filter((c) => !c.upcoming).flatMap((c) => moments(c).filter((m) => /\[(PLAY|CALL|ATTACK|QUICK|BLOCKER|DEFEATED|GO SOLO|SPEND)\]/.test(m.text) && !m.steps.length).map((m) => `${c.id}: ${m.text}`));
    expect(lost).toEqual([]);
  });
});

describe("verdicts", () => {
  it("Faceplate comes before Gorilla Arms", () => {
    const v = verdict(ASK)!;
    expect(v.tone).toBe("yes");
    expect(v.head).toContain("Zetatech Faceplate always comes first");
    expect(v.notes.map((n) => n.text).join(" ")).toMatch(/Gig you just stole.*block/s);
  });
  it("answers the question the other way round, and with after", () => {
    expect(verdict("on a gig attack does gorilla arms trigger before zetatech faceplate")!.tone).toBe("no");
    expect(verdict("does gorilla arms happen after zetatech faceplate")!.tone).toBe("yes");
    expect(verdict("does zetatech faceplate happen after gorilla arms")!.tone).toBe("no");
  });
  it("gives the order when nothing was compared, and says so when effects tie", () => {
    expect(verdict("gorilla arms and zetatech faceplate on one unit")!.head).toBe("Zetatech Faceplate comes first, then Gorilla Arms.");
    expect(verdict("zetatech faceplate and netwatch netdriver")!.tone).toBe("same");
  });
  it("lets you order effects that land together", () => {
    // "When spent" and Attack effects trigger at the same moment.
    const v = verdict("can zetatech faceplate happen before kiroshi optics")!;
    expect([v.tone, v.head, v.source]).toEqual(["same", "You choose the order.", "rules"]);
    expect(v.notes[0].text).toMatch(/belongs to your rival/);
    expect(judge("", [card("satori-sword-of-saburo"), card("the-relic-experimental-biochip")], "unit")!.tone).toBe("same");
  });
  it("puts a saved Unit ahead of Defeated effects", () => {
    const v = judge("", [card("the-relic-experimental-biochip"), card("deadman-transmitter")], "unit")!;
    expect(v.head).toBe("Deadman Transmitter comes first.");
    expect(v.why).toMatch(/The Relic.*doesn't trigger/);
  });
  it("says when an effect is simply always on", () => {
    expect(judge("", [card("saburo-arasaka-stubborn-patriarch"), card("kiroshi-optics")], "gigs")!.head).toMatch(/^Saburo Arasaka is already in effect/);
  });
  it("finishes an ability before what paying for it set off", () => {
    expect(judge("", [card("zetatech-faceplate"), card("hanako-arasaka-daughter-of-the-emperor")], "turn")!.notes[0].text).toMatch(/Hanako Arasaka finishes first and then Zetatech Faceplate/);
  });
  it("doesn't invent an order for things you do in your main phase", () => {
    expect(verdict("can I play minotaur before kerry eurodyne axe attitude audience")?.tone).not.toBe("yes");
    expect(judge("industrial assembly before judy nothing to doubt", [card("industrial-assembly"), card("judy-alvarez-nothing-to-doubt")], "turn")!.head).toMatch(/^Either/);
  });
  it("says Quick is for the defender during an attack", () => {
    expect(verdict("can I play floor it before gorilla arms steals a gig")!.notes.map((n) => n.text).join()).toMatch(/Only the player being attacked/);
  });
  it("stays quiet without two timed cards", () => {
    expect(verdict("gorilla arms")).toBeNull();
    expect(verdict("mantis blades and gorilla arms")).toBeNull();
  });
});

describe("turn order and common questions", () => {
  it("puts spending, reactions and stealing in order", () => {
    const o = flow("gigs").map((s) => s.id);
    expect(o).toEqual([...o].sort((a, b) => STEPS.findIndex((s) => s.id === a) - STEPS.findIndex((s) => s.id === b)));
    expect(o.indexOf("spend")).toBeLessThan(o.indexOf("react"));
    expect(o.indexOf("react")).toBeLessThan(o.indexOf("steal"));
  });
  it("finds the matching answer first", () => {
    for (const r of RULINGS) expect(related(r.q)[0].q).toBe(r.q);
    expect(related("do I get a gig if I beat the blocker")[0].q).toMatch(/Blocker is defeated/);
    expect(related("mulligan")[0].q).toMatch(/opening hand/);
    expect(related("purple elephants")).toEqual([]);
  });
  it("picks the scene", () => {
    expect(guessScene("break down complex turn order", [])).toBe("turn");
    expect(guessScene("who wins the fight", [])).toBe("unit");
    expect(guessScene(ASK, [])).toBe("gigs");
  });
  it("tells questions from card names", () => {
    expect(isQuestion(ASK)).toBe(true);
    expect(isQuestion("can a spent unit block")).toBe(true);
    for (const c of all) expect([c.name, isQuestion(c.name)]).toEqual([c.name, false]);
  });
});
