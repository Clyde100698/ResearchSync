"use client";

/** First name + last name inputs used by every account form. */
export function NameFields({
  first, last, onFirst, onLast, label = "", required = true,
}: {
  first: string; last: string; onFirst: (v: string) => void; onLast: (v: string) => void; label?: string; required?: boolean;
}) {
  return (
    <>
      <div>
        <label className="label">{label ? `${label}: first name` : "First name"}</label>
        <input required={required} className="input" value={first} onChange={(e) => onFirst(e.target.value)} autoComplete="given-name" />
      </div>
      <div>
        <label className="label">Last name</label>
        <input required={required} className="input" value={last} onChange={(e) => onLast(e.target.value)} autoComplete="family-name" />
      </div>
    </>
  );
}
