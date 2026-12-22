"use client";

import { useEffect, useState } from "react";
import { Select } from "@/components/ui";
import { api } from "@/lib/api";

type Lists = { departments: string[]; offices: string[] };

// The list comes from the server (backend/src/lib/departments.js), loaded once per visit.
let loading: Promise<Lists> | null = null;
const loadLists = () => (loading ??= api.get<Lists>("/departments").catch((e) => { loading = null; throw e; }));

/**
 * Dropdown of the university's departments, with library/admin offices for staff.
 * A value saved before the list existed stays selectable until it is changed.
 */
export default function DepartmentSelect({ id, value, onChange, required, disabled, blankLabel = "Choose a department…" }: {
  id?: string; value: string; onChange: (value: string) => void; required?: boolean; disabled?: boolean; blankLabel?: string;
}) {
  const [lists, setLists] = useState<Lists | null>(null);
  useEffect(() => { loadLists().then(setLists).catch(() => setLists({ departments: [], offices: [] })); }, []);

  const known = lists ? [...lists.departments, ...lists.offices] : [];
  const unlisted = value && lists && !known.includes(value);
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} required={required} disabled={disabled || !lists}>
      <option value="">{lists ? blankLabel : "Loading…"}</option>
      {unlisted && <option value={value}>{value} (old name, please choose from the list)</option>}
      {lists && (
        <>
          <optgroup label="Departments">{lists.departments.map((d) => <option key={d} value={d}>{d}</option>)}</optgroup>
          <optgroup label="Offices (staff)">{lists.offices.map((d) => <option key={d} value={d}>{d}</option>)}</optgroup>
        </>
      )}
    </Select>
  );
}
