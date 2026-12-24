"use client";

import { useState } from "react";

// Fee desk: the amount to take follows the discount typed, so the office doesn't do the sum by hand.
// Typing in Amount yourself (a part payment) stops it following.
export function DeskAmount({ due, canDiscount }: { due: number; canDiscount: boolean }) {
  const [off, setOff] = useState("");
  const [amount, setAmount] = useState(due > 0 ? String(due) : "");
  const [own, setOwn] = useState(false);
  const offRs = Number(off.replace(/[,\s]/g, "")) || 0;
  return (
    <>
      {canDiscount && (
        <div className="grid gap-3 md:grid-cols-[1fr_2fr]">
          <label className="field">Discount (Rs)
            <input className="input" name="discount" inputMode="numeric" placeholder="0" value={off}
              onChange={(e) => { setOff(e.target.value); if (!own) { const r = due - (Number(e.target.value.replace(/[,\s]/g, "")) || 0); setAmount(r > 0 ? String(r) : ""); } }} />
          </label>
          <label className="field">Reason for discount
            <input className="input" name="discount_reason" placeholder="Sibling discount, staff child, hardship" />
          </label>
        </div>
      )}
      <label className="field">Amount received (Rs)
        <input className="input text-xl font-black" name="amount" inputMode="numeric" required={offRs <= 0} value={amount}
          onChange={(e) => { setAmount(e.target.value); setOwn(true); }} />
        {due > 0 && <span className="muted text-xs">To pay {`Rs ${due.toLocaleString("en-PK")}`}{offRs > 0 ? ` − discount Rs ${offRs.toLocaleString("en-PK")} = Rs ${Math.max(0, due - offRs).toLocaleString("en-PK")}` : ""}. Take less for a part payment.</span>}
      </label>
    </>
  );
}
