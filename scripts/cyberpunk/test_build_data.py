import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import build_data as b


def product(pid, name, group=1, **ext):
    return {"productId": pid, "name": name, "groupId": group,
            "extendedData": [{"name": k, "value": v} for k, v in ext.items()]}


GROUPS = [{"groupId": 1, "name": "Set", "publishedOn": "2026-11-06T00:00:00"},
          {"groupId": 2, "name": "Next", "publishedOn": "2027-06-30T00:00:00"}]


class Catalog(unittest.TestCase):
    def build(self, *ps):
        by = {}
        for p in ps:
            by.setdefault(p["groupId"], []).append(p)
        return b.build_catalog(GROUPS, by, "2026-12-26")

    def test_printings_merge_despite_case_accents_and_variants(self):
        c = self.build(product(1, "V - Streetkid", CardType="Legend"),
                       product(2, "V - StreetKid (Iconic)", CardType="Legend"),
                       product(3, "Gilded Matón", CardType="Unit"), product(4, "Gilded Maton", CardType="Unit"))["cards"]
        self.assertEqual([x["id"] for x in c], ["gilded-maton", "v-streetkid"])
        self.assertEqual(c[1]["prints"][1]["variant"], "Iconic")

    def test_stats_are_numbers_and_majority_wins(self):
        c = self.build(product(1, "Floor It", CardType="Program", RAM="x2", Cost="01"),
                       product(2, "Floor It", CardType="Program", RAM="x1", Cost="1"),
                       product(3, "Floor It", CardType="Program", RAM="x1", Cost="1", Eddies="true"))["cards"][0]
        self.assertEqual((c["ram"], c["cost"]), (1, 1))

    def test_legend_without_go_solo_has_no_cost(self):
        c = self.build(product(1, "Fixer", CardType="Legend", Cost="0", Power="0", RAM="x2"))["cards"][0]
        self.assertIsNone(c["cost"])
        self.assertIsNone(c["power"])

    def test_zero_power_unit_keeps_its_zero(self):
        c = self.build(product(1, "Drone", CardType="Unit", Cost="2", Power="0"))["cards"][0]
        self.assertEqual(c["power"], 0)

    def test_unknown_ram_stays_unknown(self):
        self.assertIsNone(self.build(product(1, "New", CardType="Gear"))["cards"][0]["ram"])

    def test_upcoming_and_sealed(self):
        c = self.build(product(1, "Next Card", 2, CardType="Unit"), product(2, "Booster Box"))
        self.assertTrue(c["cards"][0]["upcoming"])
        self.assertEqual(c["sealed"][0]["name"], "Booster Box")

    def test_leading_bracket_is_part_of_the_name(self):
        self.assertEqual(b.split_variant("(Don't Fear) The Reaper (Brawl Champ) (Foil)"),
                         ("(Don't Fear) The Reaper", "Brawl Champ, Foil"))

    def test_text(self):
        self.assertEqual(b.clean_text("[GO SOLO] <em>(Pay &amp; go.)</em><br>[Call]:: Draw 1.<br>[Spend Icon:] Swap."),
                         "[GO SOLO] (Pay & go.)\n[CALL] Draw 1.\n[SPEND] Swap.")


class History(unittest.TestCase):
    def test_days_stay_aligned_with_gaps(self):
        h = {"dates": [], "p": {}, "low": {}}
        h = b.add_day(h, "2026-01-01", {"1N": {"m": 1, "l": 1}})
        h = b.add_day(h, "2026-01-03", {"2F": {"m": 5, "l": None}})
        h = b.add_day(h, "2026-01-02", {"1N": {"m": 2, "l": 9}})
        self.assertEqual(h["dates"], ["2026-01-01", "2026-01-02", "2026-01-03"])
        self.assertEqual(h["p"], {"1N": [1, 2, None], "2F": [None, None, 5]})
        self.assertEqual(h["low"], {"1N": 1})  # an older day never changes today's low

    def test_same_day_rerun_replaces(self):
        h = b.add_day({"dates": [], "p": {}}, "2026-01-01", {"1N": {"m": 1, "l": 1}})
        h = b.add_day(h, "2026-01-01", {"1N": {"m": 3, "l": 2}})
        self.assertEqual(h["p"], {"1N": [3]})

    def test_old_days_drop_off(self):
        h = {"dates": [], "p": {}}
        for i in range(b.HISTORY_DAYS + 5):
            h = b.add_day(h, f"d{i:04}", {"1N": {"m": i, "l": 1}})
        self.assertEqual(len(h["dates"]), b.HISTORY_DAYS)
        self.assertEqual(h["p"]["1N"][-1], b.HISTORY_DAYS + 4)


if __name__ == "__main__":
    unittest.main()
