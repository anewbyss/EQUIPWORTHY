export interface Quiz { q: string; options: string[]; answer: number; why: string }
export interface Lesson { id: string; title: string; summary: string; body: [string, string][]; dice?: boolean; quiz: Quiz[] }

/** Written for this app from how the game works; the official guide is linked for exact wording. */
export const LESSONS: Lesson[] = [
  {
    id: "win", title: "How you win", summary: "Seven Gigs, and why stealing matters",
    body: [
      ["The short version", "Each player brings six dice: d4, d6, d8, d10, d12 and d20. Every die in play is a Gig. If you begin your turn holding seven or more Gigs, you win."],
      ["Why you have to steal", "You only bring six dice, so you can't reach seven on your own. At least one has to come from your rival. That is what your Units are for."],
      ["Overtime", "Once both players have finished their seventh turn, the game becomes sudden death: the moment anyone holds seven Gigs, they win. No waiting for your next turn."],
      ["The other way to lose", "If you have to draw and your deck is empty, your rival wins on the spot."],
    ],
    quiz: [
      { q: "You steal your seventh Gig in the middle of your turn 5. What happens?", options: ["You win right away", "You win if you still have seven when your next turn starts", "Nothing: you need all twelve"], answer: 1, why: "Before Overtime you have to hold seven until your next turn starts, so your rival gets one turn to take one back." },
      { q: "Does a die showing 12 count for more Gigs than a die showing 1?", options: ["Yes", "No, each die is one Gig"], answer: 1, why: "Every die counts as exactly one Gig. The number matters for Street Cred and card effects instead." },
    ],
  },
  {
    id: "turn", title: "Your turn, step by step", summary: "Ready, draw, gain a Gig, then act",
    body: [
      ["Start phase, always in this order", "First ready your spent cards by turning them upright. Then draw one card. Then take one die from your fixer area, roll it, and put it in your Gig area. You choose which die, but the d20 always goes last."],
      ["Main phase, in any order", "Play cards, attack with Units, and use effects as often as you can afford. Two actions are limited to once a turn: selling a card, and Calling a Legend."],
      ["Opening hand", "Draw six. If you don't like them you can shuffle them back and draw six new cards, once."],
      ["Going first has a price", "The first player starts with two of their three Legends already spent, and they stay that way for that first turn. Expect to have less to spend."],
    ],
    quiz: [
      { q: "Which die can't you pick until it's the only one left?", options: ["d4", "d12", "d20"], answer: 2, why: "The d20 is always the last die out of your fixer area." },
      { q: "How many cards can you sell in one turn?", options: ["One", "Two", "As many as you like"], answer: 0, why: "You sell once per turn, so skipping a sale early costs you for the rest of the game." },
    ],
  },
  {
    id: "money", title: "Making and spending Eddies", summary: "Every card in hand is also money",
    body: [
      ["Selling", "Once per turn, show a card that has a Sell tag and place it face-down in your Eddies area. From then on it pays 1 Eddie each turn, whatever it used to cost."],
      ["Legends pay too", "Each of your three Legends can be spent for 1 Eddie, face-up or face-down. If you sell every turn, you can have about 4 to spend on turn one, 5 on turn two, and so on. The first player has 2 on turn one."],
      ["What to sell", "Early on, sell expensive cards you can't play for ages, or a second copy of something you only need once. Later, sell what no longer matters."],
      ["Spend with a plan", "Paying with a Legend means it is spent. If that Legend has a useful effect that needs it ready, pay with Eddies first."],
    ],
    quiz: [
      { q: "You sell a card that cost 7. How much is it worth each turn?", options: ["7 Eddies", "3 Eddies", "1 Eddie"], answer: 2, why: "Every sold card is worth 1, so a card you can't play soon is often the best one to sell." },
      { q: "Can a face-down Legend help pay for a card?", options: ["Yes, for 1 Eddie", "No, only face-up ones"], answer: 0, why: "All three Legends can pay from the very first turn, whether you have flipped them or not." },
    ],
  },
  {
    id: "cards", title: "The four card types", summary: "Legends, Units, Gear and Programs",
    body: [
      ["Legends", "Your three leaders. They start face-down in random order. Once per turn you can pay 1 Eddie to Call one, which flips it face-up. You don't get to peek first."],
      ["Units", "Your crew. They fight and steal Gigs. A Unit has Lag on the turn you play it, so it can't attack or use effects that spend it until your next turn."],
      ["Gear", "Upgrades you attach to a Unit or a face-up Legend. Gear goes wherever its owner goes, so if the Unit is defeated, the Gear lands in the trash with it."],
      ["Programs", "One-time effects. Pay, do what it says, put it in the trash."],
      ["Go Solo", "Some Legends can pay their cost to join the field as a ready Unit and attack at once. If they leave the field, they are out of the game for good."],
    ],
    quiz: [
      { q: "You just played a Unit with no keywords. Can it attack now?", options: ["Yes", "No, it has Lag until the end of the turn"], answer: 1, why: "Units normally wait a turn. Adrenaline is the keyword that skips the wait." },
      { q: "A Unit holding two Gear is defeated. Where does the Gear go?", options: ["Back to your hand", "It stays on the field", "To the trash with the Unit"], answer: 2, why: "Gear follows its Unit, so piling everything on one body is a risk." },
    ],
  },
  {
    id: "attack", title: "Attacking and blocking", summary: "Fight a Unit or go for the Gigs",
    body: [
      ["Pick a target", "Spend a ready Unit to attack. It can go for a spent rival Unit, which starts a fight, or for your rival's Gig area, which steals. Ready Units normally can't be attacked."],
      ["Your rival reacts", "Before anything is decided they can use Quick effects, Call a Legend, or spend a Unit with Blocker to take the attack instead."],
      ["Fights", "Compare power. Higher power wins and the loser goes to the trash. On a tie, both do."],
      ["Stealing", "A Unit with 1 or more power takes one Gig of your choice, plus one more for every full 10 power. A Unit with 0 power takes nothing."],
      ["The real decision", "Attacking spends your Unit, so it can be attacked on your rival's turn. Before you swing, ask what they can hit back with."],
    ],
    quiz: [
      { q: "A 10-power Unit attacks the Gig area and nobody blocks. How many Gigs?", options: ["One", "Two", "Ten"], answer: 1, why: "One for attacking, plus one more for reaching 10 power." },
      { q: "Your 6-power Unit goes for the Gigs, is blocked by a 2-power Unit, and wins. Do you steal?", options: ["Yes", "No"], answer: 1, why: "Once blocked, it's a fight. You defeat the blocker but take no Gig." },
      { q: "A 5-power Unit fights a 5-power Unit. Who survives?", options: ["The attacker", "The defender", "Neither"], answer: 2, why: "Ties defeat both Units." },
    ],
  },
  {
    id: "cred", title: "Street Cred and Gig values", summary: "What the numbers on your dice do", dice: true,
    body: [
      ["Street Cred", "Add up the numbers showing on your Gig dice. That total is your Street Cred. Some cards check it, often against your rival's."],
      ["Card effects read your dice", "Different cards look for different things: a Gig at 8 or more, a die at its minimum, two dice with the same value, or an even total. Roll the dice below and see which ones you'd switch on."],
      ["Which die to take", "Small dice give low, predictable numbers. Big dice give Street Cred. If your cards want values of 8 or more, only the d8, d10, d12 and d20 can get there by rolling."],
      ["Stealing changes the math", "You choose the die you steal. Taking your rival's highest one also cuts their Street Cred, and taking the right number can finish your pair."],
    ],
    quiz: [
      { q: "Your Gigs show 3, 5 and 8. What is your Street Cred?", options: ["3", "8", "16"], answer: 2, why: "It's the total of every die in your Gig area: 3 + 5 + 8." },
      { q: "Which die can never roll an 8?", options: ["d6", "d8", "d12"], answer: 0, why: "A d6 stops at 6, although a card that increases Gigs may still help other dice get there." },
    ],
  },
  {
    id: "ram", title: "RAM and deck rules", summary: "What your Legends let you play",
    body: [
      ["The basics", "Three Legends with different names, plus 40 to 50 other cards, with at most three copies of any card."],
      ["RAM is a limit, not a cost", "Add up the RAM of your Legends, color by color. A card is allowed if its RAM is no higher than your total in that color. You never spend RAM during a game."],
      ["An example", "Two Green Legends with 2 RAM each and one Red Legend with 2 give you 4 Green and 2 Red. A Green card with 4 RAM is fine. A Red card with 3 is not, and neither is any Blue card."],
      ["The trade-off", "Three Legends of one color unlock its strongest cards. Mixing colors gives you more variety but keeps you to the lower-RAM ones."],
    ],
    quiz: [
      { q: "Your Legends give 4 Blue and 2 Yellow RAM. Which card is allowed?", options: ["A Yellow card with 3 RAM", "A Blue card with 4 RAM", "A Red card with 1 RAM"], answer: 1, why: "4 is within your Blue limit. The Yellow card is over by one, and you have no Red RAM at all." },
      { q: "How many cards go in the main deck?", options: ["Exactly 40", "40 to 50", "60"], answer: 1, why: "40 is the minimum, 50 is the maximum, and your three Legends are separate." },
    ],
  },
];

export const TIPS: [string, string][] = [
  ["Start with Legends, not Units", "Legends decide which cards you may play at all. Choose three that want the same thing, then fill the deck with cards that help."],
  ["Stay close to 40", "Every extra card makes your best ones show up less. With three copies in 40 cards you see at least one in your opening six about 39% of the time; in 50 cards, about 32%."],
  ["Count your Sell tags", "Selling every turn is how you afford things. If half your deck or more can be sold, you'll rarely miss a turn."],
  ["Have something to do early", "Aim for 9 to 12 Units that cost 3 or less. A Unit played on turn one can steal on turn two."],
  ["Keep the top end small", "Four to eight cards at cost 6 or more is plenty. They win games late but sit in your hand early. At least they're good to sell."],
  ["Balance payoffs and enablers", "A card that rewards Min Gigs does nothing if nothing lowers your dice. For each payoff you rely on, run several cards that switch it on."],
  ["Bring blockers and answers", "Your Gigs are open unless something can block. Around four or more blockers and five or more ways to remove a Unit is a good start."],
  ["Change a few cards at a time", "Play a few games, write down which cards were stuck in your hand, and swap two or three. Big rewrites hide what was wrong."],
];

export const GLOSSARY: [string, string][] = [
  ["Gig", "One die in play. Start your turn with seven to win."],
  ["Min Gig / max Gig", "A die showing its lowest value (1), or its highest."],
  ["Value-pair", "Two Gigs showing the same number."],
  ["Street Cred", "The total of all the numbers on your Gig dice."],
  ["Fixer area", "Where your unused dice wait. You take one each turn, with the d20 last."],
  ["Eddies (€$)", "Money. Each card you've sold pays 1 per turn, and so does each Legend."],
  ["Sell tag", "Marks a card you can turn into an Eddie, once per turn."],
  ["RAM", "On Legends, the limit they give in their color. On other cards, how much of that limit they need."],
  ["Spend / ready", "Spent cards are turned sideways and can't be used again until they ready at the start of your turn."],
  ["Lag", "A new Unit can't attack or use effects that spend it on the turn it's played."],
  ["Call", "Pay 1 Eddie, once per turn, to flip one of your face-down Legends. Also a trigger that happens when the Legend flips."],
  ["Play", "A trigger that happens when you play the card."],
  ["Attack", "A trigger that happens when this Unit attacks, before your rival reacts."],
  ["Defeated", "A trigger that happens when this card is defeated."],
  ["Quick", "Can also be used on your rival's turn, as a reaction to an attack."],
  ["Blocker", "Spend this Unit to take an attack that was aimed elsewhere."],
  ["Go Solo", "Pay the Legend's cost to play it as a ready Unit that can attack right away. If it leaves the field, it's gone for the game."],
  ["Adrenaline", "This Unit can attack on the turn it's played."],
  ["Breach", "Steal a Gig whose value equals this Unit's power. Appears on cards from the upcoming set."],
  ["Bottom-deck", "Put a card on the bottom of its owner's deck instead of in the trash."],
  ["Overtime", "After both players' seventh turns, holding seven Gigs wins at once."],
];

export interface Die { sides: number; value: number }
export const SIDES = [4, 6, 8, 10, 12, 20];
export const rollDice = (rand = Math.random): Die[] => SIDES.map((sides) => ({ sides, value: 1 + Math.floor(rand() * sides) }));

export function gigChecks(dice: Die[]) {
  const v = dice.map((d) => d.value);
  const cred = v.reduce((a, b) => a + b, 0);
  return {
    cred,
    checks: [
      { label: "Gig at 8 or more", on: v.some((x) => x >= 8), theme: "gig-high" },
      { label: "Min Gig", on: v.some((x) => x === 1), theme: "gig-low" },
      { label: "Value-pair", on: new Set(v).size < v.length, theme: "gig-exact" },
      { label: "Even Street Cred", on: cred % 2 === 0, theme: "gig-exact" },
    ],
  };
}

/** Flashcards: harder ones (lower box) come first; ties keep a shuffled order. */
export function nextCards<T extends { id: string }>(all: T[], boxes: Record<string, number>, n: number, rand = Math.random): T[] {
  return all
    .map((c) => ({ c, k: (boxes[c.id] ?? 0) + rand() * 0.9 }))
    .sort((a, b) => a.k - b.k)
    .slice(0, n)
    .map((x) => x.c);
}
