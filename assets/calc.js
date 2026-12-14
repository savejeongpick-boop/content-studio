/* 세픽기획 | Sepik Planning — shared estimator engine
   Pure functions only: no DOM, no network. All maths is arithmetic on the
   numbers the visitor types. */
(function (root) {
  "use strict";

  // How much of a charge counts as "leak" for each usage answer.
  // 1 = the whole monthly charge is treated as avoidable.
  var USAGE_WEIGHT = {
    daily: 0,
    weekly: 0,
    monthly: 0.35,
    rare: 1
  };

  // How easy the item is to stop. Locked items still count as spend
  // but rank lower, because cancelling them costs something first.
  var EASE = {
    easy: 1,
    medium: 0.8,
    locked: 0.5,
    protected: 0
  };

  function toNumber(v) {
    var n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^\d.-]/g, ""));
    return isFinite(n) && n > 0 ? n : 0;
  }

  function compute(rows) {
    var monthly = 0;
    var leakMonthly = 0;
    var subscriptionMonthly = 0;
    var protectedMonthly = 0;
    var byCategory = {};
    var scored = [];
    var checked = 0;

    (rows || []).forEach(function (r) {
      if (!r || !r.checked) return;
      checked += 1;

      var price = toNumber(r.price);
      monthly += price;

      if (r.protected) {
        protectedMonthly += price;
      } else {
        subscriptionMonthly += price;
      }

      var cat = r.category || "";
      if (cat) byCategory[cat] = (byCategory[cat] || 0) + price;

      var weight = USAGE_WEIGHT[r.usage];
      if (weight === undefined) weight = 0;
      var leak = price * weight;
      if (leak <= 0 || r.protected) return;

      leakMonthly += leak;
      var ease = EASE[r.lock];
      if (ease === undefined) ease = 1;

      scored.push({
        id: r.id,
        name: r.name,
        category: cat,
        price: price,
        usage: r.usage,
        lock: r.lock || "easy",
        leak: leak,
        score: leak * ease
      });
    });

    scored.sort(function (a, b) {
      return b.score - a.score || b.leak - a.leak;
    });

    var categories = Object.keys(byCategory)
      .map(function (name) {
        return { name: name, amount: byCategory[name] };
      })
      .sort(function (a, b) {
        return b.amount - a.amount;
      });

    return {
      count: checked,
      monthly: monthly,
      annual: monthly * 12,
      subscriptionMonthly: subscriptionMonthly,
      protectedMonthly: protectedMonthly,
      leakMonthly: leakMonthly,
      leakAnnual: leakMonthly * 12,
      leakFiveYear: leakMonthly * 60,
      byCategory: categories,
      top: scored.slice(0, 3),
      ranked: scored
    };
  }

  var api = {
    USAGE_WEIGHT: USAGE_WEIGHT,
    EASE: EASE,
    compute: compute,
    toNumber: toNumber
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SepikCalc = api;
})(typeof window !== "undefined" ? window : globalThis);
