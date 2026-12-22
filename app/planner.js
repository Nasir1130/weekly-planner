'use client';

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { useEditor, EditorContent, Extension, Mark } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { Placeholder } from "@tiptap/extensions";
import { Plugin, PluginKey, TextSelection, Selection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { loadPlannerData, savePlannerData } from '../lib/supabase';

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PRIORITIES = ["High", "Low"];   // the Inbox's two levels (older data: Very High → High, Med → Low)
const DEFAULT_FLAT_CATEGORIES = ["School", "Friends", "Buy"];
const DEFAULT_NOTE_CATEGORIES = ["Daily Thoughts", "Projects", "Dreams"];
const RECURRENCE_OPTIONS = ["none", "weekly", "biweekly"];
const EVENT_CATEGORIES = ["Client", "Class", "Personal"];
const EVENT_CAT_COLORS = {
  Client: { text: "#185FA5", light: "#E6F1FB" },
  Class: { text: "#0F6E56", light: "#E1F5EE" },
  Personal: { text: "#2B2B2B", light: "#f2f1ee" },
};

const FLAT_CAT_PALETTE = [
  { bg: "#EEEDFE", text: "#534AB7" },
  { bg: "#E1F5EE", text: "#0F6E56" },
  { bg: "#FAEEDA", text: "#854F0B" },
  { bg: "#E6F1FB", text: "#185FA5" },
  { bg: "#FCE8F1", text: "#A3295B" },
  { bg: "#FEF3E2", text: "#9A5B13" },
  { bg: "#E8F4E5", text: "#2D7A2D" },
  { bg: "#F0ECFE", text: "#6B47B8" },
  { bg: "#E5F6F6", text: "#1A7A7A" },
  { bg: "#FDE8E8", text: "#B42525" },
];

// Separate palette for notes so colors don't clash with todo categories
const NOTE_CAT_PALETTE = [
  { bg: "#E5F6F6", text: "#1A7A7A" },  // teal
  { bg: "#FEF3E2", text: "#9A5B13" },  // warm
  { bg: "#F0ECFE", text: "#6B47B8" },  // violet
  { bg: "#E8F4E5", text: "#2D7A2D" },  // forest
  { bg: "#FCE8F1", text: "#A3295B" },  // rose
  { bg: "#E6F1FB", text: "#185FA5" },  // blue
  { bg: "#FAEEDA", text: "#854F0B" },  // amber
  { bg: "#EEEDFE", text: "#534AB7" },  // purple
  { bg: "#FDE8E8", text: "#B42525" },  // red
  { bg: "#E1F5EE", text: "#0F6E56" },  // green
];

function getCatColor(cat, categoryList) {
  const idx = categoryList.indexOf(cat);
  if (idx === -1) return FLAT_CAT_PALETTE[0];
  return FLAT_CAT_PALETTE[idx % FLAT_CAT_PALETTE.length];
}

function getNoteCatColor(cat, categoryList) {
  const idx = categoryList.indexOf(cat);
  if (idx === -1) return NOTE_CAT_PALETTE[0];
  return NOTE_CAT_PALETTE[idx % NOTE_CAT_PALETTE.length];
}

function getMondayOfCurrentWeek() {
  const today = new Date();
  const day = today.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(today);
  monday.setDate(today.getDate() + diff);
  monday.setHours(0, 0, 0, 0);
  return monday;
}

function getWeekDates(offset = 0) {
  const monday = getMondayOfCurrentWeek();
  monday.setDate(monday.getDate() + offset * 7);
  const dates = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    dates.push(d);
  }
  return dates;
}

function getMondayStr(offset = 0) {
  const dates = getWeekDates(offset);
  const d = dates[0];
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isBiweeklyVisible(anchorDate, weekOffset) {
  if (!anchorDate) return true;
  const anchor = new Date(anchorDate);
  anchor.setHours(0, 0, 0, 0);
  const currentMonday = getMondayOfCurrentWeek();
  currentMonday.setDate(currentMonday.getDate() + weekOffset * 7);
  const diffDays = Math.round((currentMonday - anchor) / (1000 * 60 * 60 * 24));
  const diffWeeks = Math.round(diffDays / 7);
  return diffWeeks % 2 === 0;
}

function formatDate(d) {
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function isToday(d) {
  const t = new Date();
  return d.getDate() === t.getDate() && d.getMonth() === t.getMonth() && d.getFullYear() === t.getFullYear();
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function formatCompletedDate(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function formatNoteTimestamp(ts) {
  const d = new Date(ts);
  const day = DAYS[(d.getDay() + 6) % 7]; // Convert Sun=0 to Mon=0 based
  const month = d.getMonth() + 1;
  const date = d.getDate();
  let hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "pm" : "am";
  hours = hours % 12 || 12;
  return `${day} ${month}/${date} ${hours}:${mins}${ampm}`;
}

function parseTimeToMinutes(t) {
  if (!t) return 9999;
  const lower = t.toLowerCase().trim();
  if (lower === "pm" || lower === "am" || lower === "evening" || lower === "morning") return lower.startsWith("a") ? 600 : 1200;
  const match = lower.match(/^(\d{1,2}):?(\d{2})?\s*(am|pm)?$/);
  if (!match) return 9999;
  let hours = parseInt(match[1], 10);
  const mins = match[2] ? parseInt(match[2], 10) : 0;
  const ampm = match[3];
  if (ampm === "pm" && hours < 12) hours += 12;
  if (ampm === "am" && hours === 12) hours = 0;
  return hours * 60 + mins;
}

function sortByTime(items) {
  return [...items].sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
}

// Given an ordered category list and their indent levels, return the names of
// all categories nested under the one at `index` (any deeper indent, until a
// category at the same or shallower level appears).
function getChildCategories(categories, indents, index) {
  const parentIndent = (indents || {})[categories[index]] || 0;
  const children = [];
  for (let i = index + 1; i < categories.length; i++) {
    const lvl = (indents || {})[categories[i]] || 0;
    if (lvl <= parentIndent) break;
    children.push(categories[i]);
  }
  return children;
}

function parseIcsFile(text) {
  const events = [];
  const blocks = text.split("BEGIN:VEVENT");
  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i].split("END:VEVENT")[0];
    const getField = (name) => {
      // Handle fields with parameters like DTSTART;TZID=America/Los_Angeles:20260415T140000
      const regex = new RegExp(`^${name}[;:](.*)$`, "m");
      const match = block.match(regex);
      if (!match) return "";
      const val = match[1];
      // If it has a colon (param;param:value), take the part after the last colon
      const colonIdx = val.indexOf(":");
      if (name === "DTSTART" || name === "DTEND" || name === "RRULE") {
        return colonIdx >= 0 ? val.slice(colonIdx + 1).trim() : val.trim();
      }
      return val.trim();
    };
    const dtStart = getField("DTSTART");
    const dtEnd = getField("DTEND");
    const summary = getField("SUMMARY").replace(/\\,/g, ",").replace(/\\n/g, "\n").replace(/\\\\/g, "\\");
    const description = getField("DESCRIPTION").replace(/\\,/g, ",").replace(/\\n/g, "\n").replace(/\\\\/g, "\\");
    const location = getField("LOCATION").replace(/\\,/g, ",");
    const rrule = getField("RRULE");

    if (!dtStart || !summary) continue;

    // Parse date/time: formats like 20260415T140000 or 20260415T140000Z or 20260415
    const parseIcsDt = (dt) => {
      if (!dt) return null;
      const clean = dt.replace(/[^0-9T]/g, "");
      const year = parseInt(clean.slice(0, 4), 10);
      const month = parseInt(clean.slice(4, 6), 10) - 1;
      const day = parseInt(clean.slice(6, 8), 10);
      let hours = 0, mins = 0;
      if (clean.includes("T") && clean.length >= 13) {
        hours = parseInt(clean.slice(9, 11), 10);
        mins = parseInt(clean.slice(11, 13), 10);
      }
      return new Date(year, month, day, hours, mins);
    };

    const startDate = parseIcsDt(dtStart);
    if (!startDate) continue;

    // Format time as "h:mmam/pm"
    const formatIcsTime = (d) => {
      if (!d) return "";
      let h = d.getHours();
      const m = String(d.getMinutes()).padStart(2, "0");
      const ampm = h >= 12 ? "pm" : "am";
      h = h % 12 || 12;
      return m === "00" ? `${h}${ampm}` : `${h}:${m}${ampm}`;
    };

    // Determine day of week
    const dayOfWeek = startDate.getDay();
    const dayKey = DAYS[dayOfWeek === 0 ? 6 : dayOfWeek - 1];

    // Determine recurrence
    let recurrence = "none";
    if (rrule) {
      if (rrule.includes("FREQ=WEEKLY") && rrule.includes("INTERVAL=2")) recurrence = "biweekly";
      else if (rrule.includes("FREQ=WEEKLY")) recurrence = "weekly";
      else if (rrule.includes("FREQ=DAILY")) recurrence = "weekly"; // approximate
    }

    // Build notes from description and location
    const notesParts = [];
    if (location) notesParts.push(location);
    if (description) notesParts.push(description);

    const endDate = parseIcsDt(dtEnd);
    const hasTime = dtStart.includes("T");

    // Check for multi-day events
    const getMondayStr = (d) => {
      const dow = d.getDay();
      const diff = dow === 0 ? -6 : 1 - dow;
      const mon = new Date(d);
      mon.setDate(d.getDate() + diff);
      return `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, "0")}-${String(mon.getDate()).padStart(2, "0")}`;
    };

    if (endDate && !hasTime) {
      // All-day event — DTEND is exclusive (e.g. DTSTART:20260415 DTEND:20260418 = 3 days: 15,16,17)
      const dayCount = Math.round((endDate - startDate) / (1000 * 60 * 60 * 24));
      if (dayCount > 1) {
        for (let d = 0; d < dayCount; d++) {
          const thisDay = new Date(startDate);
          thisDay.setDate(startDate.getDate() + d);
          const thisDow = thisDay.getDay();
          const thisDayKey = DAYS[thisDow === 0 ? 6 : thisDow - 1];
          const dayLabel = dayCount > 1 ? ` (Day ${d + 1} of ${dayCount})` : "";
          events.push({
            id: uid(),
            text: summary + dayLabel,
            time: "",
            endTime: "",
            notes: notesParts.join("\n").trim(),
            category: "Personal",
            recurrence: "none",
            bold: false,
            dayKey: thisDayKey,
            eventDate: getMondayStr(thisDay),
          });
        }
        continue;
      }
    } else if (endDate && hasTime) {
      // Timed event spanning multiple days
      const startDay = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
      const endDay = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
      const dayCount = Math.round((endDay - startDay) / (1000 * 60 * 60 * 24)) + 1;
      if (dayCount > 1) {
        for (let d = 0; d < dayCount; d++) {
          const thisDay = new Date(startDate);
          thisDay.setDate(startDate.getDate() + d);
          const thisDow = thisDay.getDay();
          const thisDayKey = DAYS[thisDow === 0 ? 6 : thisDow - 1];
          const dayLabel = ` (Day ${d + 1} of ${dayCount})`;
          const isFirst = d === 0;
          const isLast = d === dayCount - 1;
          events.push({
            id: uid(),
            text: summary + dayLabel,
            time: isFirst ? formatIcsTime(startDate) : "",
            endTime: isLast ? formatIcsTime(endDate) : "",
            notes: notesParts.join("\n").trim(),
            category: "Personal",
            recurrence: "none",
            bold: false,
            dayKey: thisDayKey,
            eventDate: getMondayStr(thisDay),
          });
        }
        continue;
      }
    }

    // Single-day event (normal case)
    const evMondayStr = getMondayStr(startDate);

    events.push({
      id: uid(),
      text: summary,
      time: hasTime ? formatIcsTime(startDate) : "",
      endTime: endDate && hasTime ? formatIcsTime(endDate) : "",
      notes: notesParts.join("\n").trim(),
      category: "Personal",
      recurrence,
      bold: false,
      dayKey,
      eventDate: recurrence === "none" ? evMondayStr : undefined,
      anchorDate: recurrence === "biweekly" ? evMondayStr : undefined,
    });
  }
  return events;
}

const DEFAULT_LIBRARY_CATEGORIES = ["Reference", "Contacts", "Ideas"];

// Returns a Set of category names that should be hidden because a parent
// above them has its nested categories hidden.
function getHiddenSet(categories, indents, hiddenNested) {
  const hidden = new Set();
  if (!hiddenNested) return hidden;
  categories.forEach((cat, i) => {
    if (hiddenNested[cat]) {
      getChildCategories(categories, indents, i).forEach(child => hidden.add(child));
    }
  });
  return hidden;
}

// Small toggle on a parent heading: show / hide its subcategories
function NestedToggle({ hidden, count, onClick }) {
  return (
    <button onClick={e => { e.stopPropagation(); onClick(); }} data-nested-toggle style={{
      fontSize: 12, lineHeight: 1, padding: "3px 6px", marginLeft: 6,
      background: "transparent", color: "#A8A29A", border: "none",
      borderRadius: 6, cursor: "pointer", whiteSpace: "nowrap",
    }}
      onMouseEnter={e => { e.currentTarget.style.background = "#E6E0D6"; e.currentTarget.style.color = "#666663"; }}
      onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#A8A29A"; }}
      title={hidden ? `Show ${count} subcategor${count === 1 ? "y" : "ies"}` : "Hide subcategories"}
    >{hidden ? `⊕ ${count}` : "⊖"}</button>
  );
}

// Top-level headings sit on a soft band; subcategories hang off a thin guide line
const HEAD_BAND = "#F1EDE6";
const GUIDE = "#E3DDD2";
const headLook = (indent) => (indent > 0
  ? { padding: "5px 0", borderBottom: "0.5px solid " + GUIDE }
  : { padding: "6px 10px", background: HEAD_BAND, borderRadius: 7, borderBottom: "none" });
// The block around a category: nested ones get the guide line on the left
const catBlockLook = (indent, hasOpenChildren, gap) => (indent > 0
  ? { marginLeft: indent * 24 - 14, paddingLeft: 12, borderLeft: "2px solid " + GUIDE, paddingBottom: gap, marginBottom: 0, position: "relative" }
  : { marginLeft: 0, marginBottom: hasOpenChildren ? 4 : gap, position: "relative" });
// Rename pencils show only when you point at a heading (always faintly on touch screens)
const HEAD_CSS = `
[data-cat-dragging] { opacity: 0.45; }
[data-entry-id] > .page-indent { opacity: 0; transition: opacity 0.12s; }
[data-entry-id]:hover > .page-indent { opacity: 1; }
@media (hover: none) { [data-entry-id] > .page-indent { opacity: 1; } }
.rename-btn { opacity: 0; transition: opacity 0.15s; }
[data-cat-head]:hover .rename-btn, .rename-btn:focus { opacity: 1; }
@media (hover: none) { .rename-btn { opacity: 0.6; } }
`;

const defaultData = () => ({
  schedule: DAYS.reduce((acc, day) => ({ ...acc, [day]: [] }), {}),
  todos: {
    priority: PRIORITIES.reduce((acc, p) => ({ ...acc, [p]: [] }), {}),
    flat: DEFAULT_FLAT_CATEGORIES.reduce((acc, c) => ({ ...acc, [c]: [] }), {}),
  },
  completed: [],
  collapsed: {},
  showCompleted: false,
  showAllCompleted: false,
  weekOffset: 0,
  manualWeeklyTasks: [],
  weeklyTaskChecks: {},
  flatCategories: DEFAULT_FLAT_CATEGORIES,
  activeTab: "todo",
  notes: {},
  noteCategories: DEFAULT_NOTE_CATEGORIES,
  noteCollapsed: {},
  library: {},            // { "Reference": [ { id, text, createdAt, updatedAt } ] }
  libraryCategories: DEFAULT_LIBRARY_CATEGORIES,
  libraryCollapsed: {},
  categoryIndents: {},    // { "Assignments": 1 } — indent level per flat category
  noteIndents: {},
  libraryIndents: {},
  hiddenNested: {},       // { "School": true } — hide child categories entirely
  noteHiddenNested: {},
  libraryHiddenNested: {},
});

async function loadData() {
  try {
    const data = await loadPlannerData();
    if (data) {
      const def = defaultData();
      return {
        ...def,
        ...data,
        todos: {
          priority: (() => {
            const op = data.todos?.priority || {};
            return { High: [...(op["Very High"] || []), ...(op.High || [])], Low: [...(op.Med || []), ...(op.Low || [])] };
          })(),
          flat: { ...def.todos.flat, ...(data.todos?.flat || {}) },
        },
        // Migration: derive flatCategories from existing flat keys if not present
        flatCategories: data.flatCategories || Object.keys(data.todos?.flat || def.todos.flat),
        noteCategories: data.noteCategories || DEFAULT_NOTE_CATEGORIES,
        notes: data.notes || {},
        noteCollapsed: data.noteCollapsed || {},
        activeTab: data.activeTab || "todo",
        library: data.library || {},
        libraryCategories: data.libraryCategories || DEFAULT_LIBRARY_CATEGORIES,
        libraryCollapsed: data.libraryCollapsed || {},
        categoryIndents: data.categoryIndents || {},
        noteIndents: data.noteIndents || {},
        libraryIndents: data.libraryIndents || {},
        hiddenNested: data.hiddenNested || {},
        noteHiddenNested: data.noteHiddenNested || {},
        libraryHiddenNested: data.libraryHiddenNested || {},
      };
    }
    return null;
  } catch (e) {
    console.error("Load failed:", e);
    return null;
  }
}

// Saves are serialized: only one request is in flight at a time, and if
// several saves are requested while one is running, only the newest is sent
// next. This keeps an older save from landing after a newer one — important
// now that floating note panels autosave as you type.
let saveInFlight = false;
let pendingSave = null;
async function saveData(data) {
  pendingSave = data;
  if (saveInFlight) return;
  saveInFlight = true;
  try {
    while (pendingSave) {
      const next = pendingSave;
      pendingSave = null;
      try {
        await savePlannerData(next);
      } catch (e) {
        console.error("Save failed:", e);
      }
    }
  } finally {
    saveInFlight = false;
  }
}

const sampleData = defaultData;

// ─── SHARED COMPONENTS ───────────────────────────────────────────

function Modal({ children, onClose, wide }) {
  const backdropRef = useRef(null);
  const handleMouseDown = (e) => {
    // Only close if the click started directly on the backdrop
    if (e.target === backdropRef.current) onClose();
  };
  return (
    <div ref={backdropRef} style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)",
      display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000,
      padding: "1rem",
    }} onMouseDown={handleMouseDown}>
      <div onMouseDown={e => e.stopPropagation()} style={{
        background: "#FAF8F5",
        border: "1px solid #b4b2a9",
        borderRadius: "12px",
        padding: "1.5rem", width: "100%", maxWidth: wide ? 980 : 640,
        boxShadow: "0 8px 40px rgba(0,0,0,0.3)",
        position: "relative", zIndex: 1001,
        maxHeight: "90vh", overflowY: "auto",
      }}>
        {children}
      </div>
    </div>
  );
}

// A category name you can rename in place: click the ✎ (or double-click the name)
function InlineName({ value, onRename, style }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value);
  const [bad, setBad] = useState(false);
  useEffect(() => { if (!editing) setV(value); }, [value, editing]);
  const stop = (e) => e.stopPropagation();
  const commit = (fromBlur) => {
    const t = v.trim();
    if (!t || t === value) { setEditing(false); setV(value); setBad(false); return; }
    if (onRename(t) === false) {
      if (fromBlur) { setEditing(false); setV(value); setBad(false); } else setBad(true);
      return;
    }
    setEditing(false);
  };
  if (editing) {
    return (
      <input autoFocus value={v} data-rename-input="" aria-label="Category name"
        title={bad ? "That name is already used" : "Enter to save · Esc to cancel"}
        onClick={stop} onMouseDown={stop} onDoubleClick={stop}
        onChange={e => { setV(e.target.value); setBad(false); }}
        onKeyDown={e => { e.stopPropagation(); if (e.key === "Enter") commit(false); if (e.key === "Escape") { setEditing(false); setV(value); setBad(false); } }}
        onBlur={() => commit(true)}
        style={{ ...style, padding: "1px 6px", minWidth: 140, border: bad ? "1px solid #E24B4A" : "1px solid #85B7EB", borderRadius: 4, background: "#FFFDFA", fontFamily: "inherit" }} />
    );
  }
  return (
    <>
      <span style={style} data-cat-name={value}>{value}</span>
      <button className="rename-btn" onClick={e => { e.stopPropagation(); setEditing(true); }} onMouseDown={stop} title="Rename" aria-label={`Rename ${value}`}
        style={{ fontSize: 12, lineHeight: 1, padding: "1px 4px", marginLeft: 3, border: "none", background: "transparent", color: "#c9c7c0", cursor: "pointer" }}
        onMouseEnter={e => { e.currentTarget.style.color = "#666663"; }}
        onMouseLeave={e => { e.currentTarget.style.color = "#c9c7c0"; }}>✎</button>
    </>
  );
}

function CollapseArrow({ collapsed }) {
  return (
    <span style={{
      display: "inline-block", fontSize: 12, color: "#999996",
      transition: "transform 0.15s ease", transform: collapsed ? "rotate(-90deg)" : "rotate(0deg)",
      marginRight: 6, userSelect: "none",
    }}>&#9660;</span>
  );
}

// ─── LINKS & ADDRESSES ───────────────────────────────────────────
const URL_RE = /(?:https?:\/\/|www\.)[^\s<]*[^\s<.,;:!?)\]'"]/g;
const urlHref = (u) => (/^https?:\/\//i.test(u) ? u : "https://" + u);
// A US-style street address: number + street name + street type, optionally
// followed by a unit, city, state and ZIP. e.g. "1234 Wilshire Blvd, Suite 200,
// Santa Monica, CA 90401". Cities must be Capitalized so trailing prose
// ("…St, then lunch") isn't swallowed.
const STREET_TYPES = "Street|St|Avenue|Ave|Boulevard|Blvd|Road|Rd|Drive|Dr|Lane|Ln|Way|Place|Pl|Court|Ct|Circle|Cir|Terrace|Ter|Parkway|Pkwy|Highway|Hwy|Square|Sq|Trail|Trl|Plaza|Plz|Alley|Aly|Row|Walk|Broadway|Promenade";
const ADDRESS_RE = new RegExp(
  "\\b\\d{1,6}[A-Za-z]?\\s+" +                                   // 1234 / 12B
  "(?:[NSEW]\\.?\\s+)?" +                                        // optional N / S. / E / W
  "(?:[A-Za-z0-9.'-]+\\s+){0,4}?" +                              // street name words
  "(?:" + STREET_TYPES + ")\\b\\.?" +                            // street type
  "(?:,?\\s*(?:#|Suite|Ste\\.?|Apt\\.?|Unit|Fl\\.?|Floor)\\s*[\\w-]+)?" +   // unit
  "(?:,\\s*[A-Z][A-Za-z.'-]*(?:\\s+[A-Z][A-Za-z.'-]*){0,3})?" +  // , City Name
  "(?:,?\\s+[A-Z]{2}\\b)?" +                                     // , CA
  "(?:\\s+\\d{5}(?:-\\d{4})?)?",                                 // 90401
  "g"
);
const mapsUrl = (address) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address);

// Split text into plain / url / address pieces (URLs win where they overlap)
function linkSegments(text) {
  const out = [];
  let last = 0;
  const pushText = (chunk) => {
    let i = 0;
    for (const m of chunk.matchAll(ADDRESS_RE)) {
      if (m.index > i) out.push({ type: "text", value: chunk.slice(i, m.index) });
      out.push({ type: "address", value: m[0] });
      i = m.index + m[0].length;
    }
    if (i < chunk.length) out.push({ type: "text", value: chunk.slice(i) });
  };
  for (const m of text.matchAll(URL_RE)) {
    if (m.index > last) pushText(text.slice(last, m.index));
    out.push({ type: "url", value: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) pushText(text.slice(last));
  return out;
}

function Linkify({ children, style }) {
  if (typeof children !== "string") return <span style={style}>{children}</span>;
  const parts = linkSegments(children);
  if (parts.every(p => p.type === "text")) return <span style={style}>{children}</span>;
  return (
    <span style={style}>
      {parts.map((part, i) =>
        part.type === "url" ? (
          <a key={i} href={urlHref(part.value)} target="_blank" rel="noopener noreferrer"
            onClick={e => e.stopPropagation()}
            style={{ color: "#185FA5", textDecoration: "underline", wordBreak: "break-all" }}
          >{part.value.length > 40 ? part.value.slice(0, 37) + "..." : part.value}</a>
        ) : part.type === "address" ? (
          <a key={i} href={mapsUrl(part.value)} target="_blank" rel="noopener noreferrer"
            onClick={e => e.stopPropagation()} title="Open in Google Maps"
            style={{ color: "#185FA5", textDecoration: "underline" }}
          >{part.value}</a>
        ) : <span key={i}>{part.value}</span>
      )}
    </span>
  );
}

// ─── WIKI LINKS ──────────────────────────────────────────────────
// A link is written [[Page Title]]. Pages are matched by title (case- and
// spacing-insensitive) among Library entries.
const WIKI_RE = /\[\[([^\[\]\n]+?)\]\]/g;
const normTitle = (s) => (s || "").trim().replace(/\s+/g, " ").toLowerCase();
function linkRegexFor(title) {
  const body = (title || "").trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp("\\[\\[\\s*" + body + "\\s*\\]\\]", "gi");
}
function extractLinks(text) {
  const seen = new Set(), out = [];
  for (const m of (text || "").matchAll(WIKI_RE)) {
    const t = m[1].trim();
    if (t && !seen.has(normTitle(t))) { seen.add(normTitle(t)); out.push(t); }
  }
  return out;
}
function linkAtPos(text, pos) {
  for (const m of (text || "").matchAll(WIKI_RE)) {
    if (pos >= m.index && pos <= m.index + m[0].length) return { title: m[1].trim(), start: m.index, end: m.index + m[0].length };
  }
  return null;
}
// ⌘K / link button: unlink if the cursor is on a link, otherwise link the selection.
// Returns { text, start, end } for the new text + selection, or null to do nothing.
function toggleLink(text, start, end) {
  const hit = linkAtPos(text, start);
  if (hit && end <= hit.end) {
    const inner = text.slice(hit.start + 2, hit.end - 2);
    return { text: text.slice(0, hit.start) + inner + text.slice(hit.end), start: hit.start, end: hit.start + inner.length };
  }
  if (start === end) return null;
  let s = start, e = end;
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  const sel = text.slice(s, e);
  if (!sel || /[\n\[\]]/.test(sel)) return null;
  return { text: text.slice(0, s) + "[[" + sel + "]]" + text.slice(e), start: s + 2, end: s + 2 + sel.length };
}
function unlinkAll(text, title) {
  return text.replace(linkRegexFor(title), m => m.slice(2, -2).trim());
}
// ─── ⌘K LINKS (auto-linking words) ─────────────────────────────────
// data.links = [{ id, term, pageId, category, scope: "category" | "universal" }]
// A link applies to an entry when: it's universal, or the entry is a Library
// page in the link's category, or the entry opted in (entry.linkOn) — and the
// entry hasn't opted out (entry.linkOff). A page never links to itself.
function linkApplies(link, ctx) {
  if (link.pageId && link.pageId === ctx.entryId) return false;
  if ((ctx.linkOff || []).includes(link.id)) return false;
  if ((ctx.linkOn || []).includes(link.id)) return true;
  if (link.scope === "universal") return true;
  return ctx.kind === "library" && !!link.category && ctx.category === link.category;
}
const termPattern = (term) => term.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
// Where do these links' words appear in `text`? Skips [[bracket links]] and URLs.
function findAutoLinks(text, links) {
  if (!text || !links || !links.length) return [];
  const sorted = links.filter(l => normTitle(l.term)).sort((a, b) => b.term.length - a.term.length);
  if (!sorted.length) return [];
  const byNorm = new Map(sorted.map(l => [normTitle(l.term), l]));
  const re = new RegExp("(?<![\\p{L}\\p{N}_])(?:" + sorted.map(l => termPattern(l.term)).join("|") + ")(?![\\p{L}\\p{N}_])", "giu");
  const blocked = [];
  for (const m of text.matchAll(WIKI_RE)) blocked.push([m.index, m.index + m[0].length]);
  for (const m of text.matchAll(URL_RE)) blocked.push([m.index, m.index + m[0].length]);
  const out = [];
  for (const m of text.matchAll(re)) {
    const s0 = m.index, e0 = s0 + m[0].length;
    if (blocked.some(([a, b]) => s0 < b && e0 > a)) continue;
    const link = byNorm.get(normTitle(m[0]));
    if (link) out.push({ start: s0, end: e0, link });
  }
  return out;
}
function withLinkPrefs(entry, prefs) {
  if (!prefs) return entry;
  const out = { ...entry };
  ["linkOn", "linkOff"].forEach(k => { const v = prefs[k] || []; if (v.length) out[k] = v; else delete out[k]; });
  return out;
}
const samePrefs = (entry, prefs) => !prefs || (
  JSON.stringify(entry.linkOn || []) === JSON.stringify(prefs.linkOn || []) &&
  JSON.stringify(entry.linkOff || []) === JSON.stringify(prefs.linkOff || []));
const prefsOf = (entry) => ({ linkOn: entry?.linkOn || [], linkOff: entry?.linkOff || [] });

const entryLabel = (entry) => (entry?.title || (entry?.text || "").split("\n")[0]
  .replace(/^#{1,3}\s+|^\s*(?:[-*•]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, "")
  .replace(/\*\*|__|\[\[|\]\]/g, "").replace(new RegExp(SIZE_RE_SRC, "g"), "$2").slice(0, 40) || "Untitled");

// Under the editor: the page's outgoing links, and the pages that link here
function LinkStrip({ text, exists, backlinks, onFollow, onUnlink, onOpenRef, autoLinks, onFollowAuto, onUnlinkAuto }) {
  const links = extractLinks(text);
  const autos = [];
  const seenAuto = new Set();
  findAutoLinks(text, autoLinks).forEach(h => { if (!seenAuto.has(h.link.id)) { seenAuto.add(h.link.id); autos.push(h.link); } });
  if (!links.length && !autos.length && !(backlinks && backlinks.length)) return null;
  const chip = (ok) => ({
    display: "inline-flex", alignItems: "center", borderRadius: 12, overflow: "hidden",
    border: ok ? "1px solid #85B7EB" : "1px dashed #b4b2a9", background: ok ? "#E6F1FB" : "transparent",
  });
  const chipBtn = (ok) => ({
    fontSize: 12, padding: "2px 4px 2px 9px", border: "none", borderRadius: 0, background: "transparent",
    color: ok ? "#185FA5" : "#666663", cursor: "pointer", fontFamily: "inherit", lineHeight: 1.4,
  });
  const meta = (e) => e.metaKey || e.ctrlKey;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12 }}>
      {(links.length > 0 || autos.length > 0) && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <span style={{ color: "#999996", marginRight: 2 }}>Links:</span>
          {autos.map(l => (
            <span key={"auto-" + l.id} style={chip(l.exists)} data-link-chip={l.term}>
              <button onMouseDown={e => e.preventDefault()} onClick={e => onFollowAuto(l.id, meta(e))}
                title={l.exists ? "Open here · ⌘-click opens a separate window" : "Page doesn't exist yet — click to create it"}
                style={chipBtn(l.exists)}>{l.exists ? l.term : `+ ${l.term}`}</button>
              <button onMouseDown={e => e.preventDefault()} onClick={() => onUnlinkAuto(l.id)} title="Don't link this word on this page"
                style={{ ...chipBtn(l.exists), padding: "2px 8px 2px 3px", color: "#999996" }}>×</button>
            </span>
          ))}
          {links.map(t => {
            const ok = exists(t);
            return (
              <span key={t} style={chip(ok)} data-link-chip={t}>
                <button onMouseDown={e => e.preventDefault()} onClick={e => onFollow(t, meta(e))}
                  title={ok ? "Open here · ⌘-click opens a separate window" : "Page doesn't exist yet — click to create it"}
                  style={chipBtn(ok)}>{ok ? t : `+ ${t}`}</button>
                <button onMouseDown={e => e.preventDefault()} onClick={() => onUnlink(t)} title="Unlink (keeps the words)"
                  style={{ ...chipBtn(ok), padding: "2px 8px 2px 3px", color: "#999996" }}>×</button>
              </span>
            );
          })}
        </div>
      )}
      {backlinks && backlinks.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <span style={{ color: "#999996", marginRight: 2 }}>Linked from:</span>
          {backlinks.map(ref => (
            <span key={ref.kind + ref.entry.id} style={{ ...chip(true), background: "#f2f1ee", borderColor: "#DDD7CC" }} data-backlink={entryLabel(ref.entry)}>
              <button onMouseDown={e => e.preventDefault()} onClick={e => onOpenRef(ref, meta(e))}
                title="Open here · ⌘-click opens a separate window"
                style={{ ...chipBtn(true), color: "#444441", padding: "2px 9px" }}>↩ {entryLabel(ref.entry)}</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function FormattedText({ children, onLink, linkExists, autoLinks, onAutoLink }) {
  if (typeof children !== "string") return <span>{children}</span>;
  // Words linked with ⌘K become links; everything else gets URL / address linking
  const withAuto = (str, key) => {
    const hits = onAutoLink ? findAutoLinks(str, autoLinks) : [];
    if (!hits.length) return <Linkify key={key}>{str}</Linkify>;
    const out = [];
    let last = 0;
    hits.forEach((h, i) => {
      if (h.start > last) out.push(<Linkify key={`${key}-t${i}`}>{str.slice(last, h.start)}</Linkify>);
      out.push(
        <a key={`${key}-a${i}`} href="#" data-auto-link={h.link.term}
          onClick={e => { e.preventDefault(); e.stopPropagation(); onAutoLink(h.link.id, e.metaKey || e.ctrlKey); }}
          title={h.link.exists ? "Open · ⌘-click opens a separate window" : "Page doesn't exist yet — click to create it"}
          style={{ color: h.link.exists ? "#185FA5" : "#888885", textDecoration: "underline", textDecorationStyle: h.link.exists ? "solid" : "dashed", textUnderlineOffset: 2, cursor: "pointer" }}
        >{str.slice(h.start, h.end)}</a>);
      last = h.end;
    });
    if (last < str.length) out.push(<Linkify key={`${key}-end`}>{str.slice(last)}</Linkify>);
    return <span key={key}>{out}</span>;
  };
  // Split by formatting markers: **bold** and __underline__
  // Process line by line to preserve whitespace/newlines
  const formatLine = (line, lineIdx) => {
    // sized words first: {+big+} etc. (may hold bold/underline inside)
    const sizeRe = new RegExp(SIZE_RE_SRC, "g");
    if (sizeRe.test(line)) {
      sizeRe.lastIndex = 0;
      const out = []; let last = 0, sm, k = 0;
      while ((sm = sizeRe.exec(line)) !== null) {
        if (sm.index > last) out.push(<span key={`${lineIdx}-s${k++}`}>{formatPlain(line.slice(last, sm.index), `${lineIdx}-p${k}`)}</span>);
        out.push(<span key={`${lineIdx}-s${k++}`} data-size={SIZE_LEVEL[sm[1]]} style={{ fontSize: SIZE_EM[String(SIZE_LEVEL[sm[1]])] }}>{formatPlain(sm[2], `${lineIdx}-z${k}`)}</span>);
        last = sizeRe.lastIndex;
      }
      if (last < line.length) out.push(<span key={`${lineIdx}-s${k++}`}>{formatPlain(line.slice(last), `${lineIdx}-e${k}`)}</span>);
      return out;
    }
    return formatPlain(line, lineIdx);
  };
  const formatPlain = (line, lineIdx) => {
    // Regex to match **bold** and __underline__ patterns
    const regex = /(\*\*(.+?)\*\*|__(.+?)__)/g;
    const parts = [];
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(line)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ type: "text", content: line.slice(lastIndex, match.index) });
      }
      if (match[2]) {
        parts.push({ type: "bold", content: match[2] });
      } else if (match[3]) {
        parts.push({ type: "underline", content: match[3] });
      }
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < line.length) {
      parts.push({ type: "text", content: line.slice(lastIndex) });
    }
    if (parts.length === 0) parts.push({ type: "text", content: line });
    return parts.map((part, i) => {
      const key = `${lineIdx}-${i}`;
      // Apply linkify to each text segment
      if (part.type === "bold") return <strong key={key}>{withAuto(part.content, key + "b")}</strong>;
      if (part.type === "underline") return <span key={key} style={{ textDecoration: "underline" }}>{withAuto(part.content, key + "u")}</span>;
      return withAuto(part.content, key);
    });
  };
  // Pull out [[links]] first, then apply bold/underline to the text between them
  const renderLine = (line, lineIdx) => {
    const pieces = line.split(WIKI_RE);  // odd indices are link titles
    if (pieces.length === 1) return formatLine(line, lineIdx);
    return pieces.map((piece, j) => {
      if (j % 2 === 0) return piece ? <span key={j}>{formatLine(piece, `${lineIdx}-${j}`)}</span> : null;
      const title = piece.trim();
      const ok = linkExists ? linkExists(title) : true;
      if (!onLink) return <span key={j}>{title}</span>;
      return (
        <a key={j} href="#" data-wiki-link={title}
          onClick={e => { e.preventDefault(); e.stopPropagation(); onLink(title, e.metaKey || e.ctrlKey); }}
          title={ok ? "Open · ⌘-click opens a separate window" : "Page doesn't exist yet — click to create it"}
          style={{
            color: ok ? "#185FA5" : "#888885", textDecoration: "underline",
            textDecorationStyle: ok ? "solid" : "dashed", textUnderlineOffset: 2, cursor: "pointer",
          }}>{title}</a>
      );
    });
  };
  const renderBlock = (line, i) => {
    if (RULE_RE.test(line)) return <span style={{ display: "inline-block", width: "100%", borderTop: "1px solid #c9c7c0", verticalAlign: "middle", height: 0 }} />;
    const h = line.match(HEADING_RE);
    if (h) return <span style={{ fontWeight: 650, fontSize: h[1].length === 1 ? "1.25em" : h[1].length === 2 ? "1.12em" : "1.04em" }}>{renderLine(h[2], i)}</span>;
    const li = parseListLine(line);
    if (!li) return renderLine(line, i);
    const marker = li.type === "orderedList" ? `${li.num}. ` : li.type === "taskList" ? (li.checked ? "☑ " : "☐ ") : "•  ";
    return (
      <>
        {" ".repeat(li.indent * 2)}
        <span style={{ color: "#888885" }}>{marker}</span>
        {li.checked
          ? <span style={{ color: "#999996", textDecoration: "line-through" }}>{renderLine(li.body, i)}</span>
          : renderLine(li.body, i)}
      </>
    );
  };
  const lines = children.split("\n");
  return (
    <span>
      {lines.map((line, i) => (
        <span key={i}>
          {i > 0 && "\n"}
          {renderBlock(line, i)}
        </span>
      ))}
    </span>
  );
}

function RecurrenceTag({ recurrence }) {
  if (recurrence === "none") return null;
  return (
    <span style={{ fontSize: 12, fontWeight: 400, color: "#999996", marginLeft: 3 }}>
      {recurrence === "weekly" ? "(R)" : "(R2)"}
    </span>
  );
}

// ─── REUSABLE CATEGORY MANAGER (used for both todo + notes) ──────

// ─── POINTER DRAG ───
// Moves things by following the mouse directly instead of the browser's
// built-in drag-and-drop, which some setups refuse (the drag "snaps back").
// Press, move a few pixels, and a small label follows the pointer; release to
// drop, Esc to cancel. The page scrolls when you hold near the top or bottom.
function startPointerDrag(e, { label, onStart, onMove, onDrop, onEnd }) {
  if (e.button !== 0) return;
  const t = e.target;
  if (t.closest && t.closest("button, input, textarea, select, a, [contenteditable='true'], [data-no-drag]")) return;
  const sx = e.clientX, sy = e.clientY;
  let active = false, ghost = null, lastX = sx, lastY = sy, scrollTimer = null;
  const place = () => { if (ghost) { ghost.style.left = lastX + 14 + "px"; ghost.style.top = lastY + 10 + "px"; } };
  const autoScroll = () => {
    const edge = 70, h = window.innerHeight;
    let dy = 0;
    if (lastY < edge) dy = -Math.ceil((edge - lastY) / 4);
    else if (lastY > h - edge) dy = Math.ceil((lastY - (h - edge)) / 4);
    if (dy) { window.scrollBy(0, dy); onMove && onMove(lastX, lastY); }
  };
  const move = (ev) => {
    lastX = ev.clientX; lastY = ev.clientY;
    if (!active) {
      if (Math.abs(lastX - sx) + Math.abs(lastY - sy) < 6) return;
      active = true;
      ghost = document.createElement("div");
      ghost.textContent = label;
      ghost.setAttribute("data-drag-ghost", "");
      Object.assign(ghost.style, { position: "fixed", zIndex: 9999, pointerEvents: "none", padding: "4px 10px", borderRadius: "6px",
        background: "#2B2B2B", color: "#FAF8F5", fontSize: "13px", fontWeight: "500", boxShadow: "0 4px 14px rgba(0,0,0,0.25)", whiteSpace: "nowrap", opacity: "0.92" });
      document.body.appendChild(ghost);
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      scrollTimer = setInterval(autoScroll, 30);
      onStart && onStart();
    }
    ev.preventDefault();
    place();
    onMove && onMove(lastX, lastY);
  };
  const cleanup = () => {
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("pointercancel", cancel, true);
    if (scrollTimer) clearInterval(scrollTimer);
    if (ghost) ghost.remove();
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
  };
  const swallowClick = () => {
    // the release must not also count as a click (which would open / close the category)
    const stop = (ce) => { ce.stopPropagation(); ce.preventDefault(); };
    window.addEventListener("click", stop, true);
    setTimeout(() => window.removeEventListener("click", stop, true), 0);
  };
  const up = () => { cleanup(); if (active) { swallowClick(); onDrop && onDrop(); } onEnd && onEnd(); };
  const cancel = () => { cleanup(); onEnd && onEnd(); };
  const key = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); cancel(); } };
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", cancel, true);
  window.addEventListener("keydown", key, true);
}

function ManageCategoriesModal({ title, description, categories, palette, onSave, onClose, reservedNames, indents }) {
  const [cats, setCats] = useState(categories.map(c => ({ name: c, originalName: c })));
  const [catIndents, setCatIndents] = useState(() => {
    const result = {};
    categories.forEach(c => { result[c] = (indents || {})[c] || 0; });
    return result;
  });
  const [newCat, setNewCat] = useState("");
  const [error, setError] = useState("");
  const [dragIdx, setDragIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);
  const newRef = useRef(null);
  const hasIndents = indents !== undefined;

  const addCat = () => {
    const trimmed = newCat.trim();
    if (!trimmed) return;
    if (cats.some(c => c.name.toLowerCase() === trimmed.toLowerCase()) || (reservedNames || []).some(r => r.toLowerCase() === trimmed.toLowerCase())) {
      setError("That name is already in use");
      return;
    }
    setCats([...cats, { name: trimmed, originalName: null }]);
    setCatIndents({ ...catIndents, [trimmed]: 0 });
    setNewCat("");
    setError("");
  };

  const renameCat = (idx, newName) => {
    const oldName = cats[idx].name;
    const updated = [...cats];
    updated[idx] = { ...updated[idx], name: newName };
    setCats(updated);
    if (hasIndents && oldName !== newName) {
      const ni = { ...catIndents };
      ni[newName] = ni[oldName] || 0;
      delete ni[oldName];
      setCatIndents(ni);
    }
    setError("");
  };

  const removeCat = (idx) => {
    const name = cats[idx].name;
    setCats(cats.filter((_, i) => i !== idx));
    if (hasIndents) {
      const ni = { ...catIndents };
      delete ni[name];
      setCatIndents(ni);
    }
    setError("");
  };

  const moveCat = (fromIdx, toIdx) => {
    if (toIdx < 0 || toIdx >= cats.length) return;
    const updated = [...cats];
    const [item] = updated.splice(fromIdx, 1);
    updated.splice(toIdx, 0, item);
    setCats(updated);
  };

  const setIndent = (catName, level) => {
    const clamped = Math.max(0, Math.min(2, level));
    setCatIndents({ ...catIndents, [catName]: clamped });
  };

  const dragIdxRef = useRef(null);
  const overIdxRef = useRef(null);
  const startRowDrag = (e, idx) => startPointerDrag(e, {
    label: cats[idx].name || "Category",
    onStart: () => { dragIdxRef.current = idx; setDragIdx(idx); },
    onMove: (x, y) => {
      const el = document.elementFromPoint(x, y);
      const row = el && el.closest && el.closest("[data-catwin-row]");
      if (!row) return;
      const to = Number(row.dataset.catwinRow);
      if (overIdxRef.current !== to) { overIdxRef.current = to; setDragOverIdx(to); }
    },
    onDrop: () => {
      const from = dragIdxRef.current, to = overIdxRef.current;
      if (from !== null && to !== null && from !== to) moveCat(from, to);
    },
    onEnd: () => { dragIdxRef.current = null; overIdxRef.current = null; setDragIdx(null); setDragOverIdx(null); },
  });
  const handleCatDragStart = (e, idx) => {
    setDragIdx(idx);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(idx));
    e.currentTarget.style.opacity = "0.4";
  };
  const handleCatDragEnd = (e) => {
    e.currentTarget.style.opacity = "1";
    setDragIdx(null);
    setDragOverIdx(null);
  };
  const handleCatDragOver = (e, idx) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragOverIdx(idx);
  };
  const handleCatDrop = (e, toIdx) => {
    e.preventDefault();
    if (dragIdx !== null && dragIdx !== toIdx) moveCat(dragIdx, toIdx);
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const handleSave = () => {
    const names = cats.map(c => c.name.trim()).filter(Boolean);
    const lowerNames = names.map(n => n.toLowerCase());
    const dupes = lowerNames.filter((n, i) => lowerNames.indexOf(n) !== i);
    if (dupes.length > 0) { setError("Duplicate category names aren't allowed"); return; }
    if ((reservedNames || []).some(r => names.some(n => n.toLowerCase() === r.toLowerCase()))) {
      setError("That name conflicts with a reserved name"); return;
    }
    const renames = {};
    const deletions = [];
    categories.forEach(orig => {
      const match = cats.find(c => c.originalName === orig);
      if (!match) deletions.push(orig);
      else if (match.name.trim() !== orig) renames[orig] = match.name.trim();
    });
    const additions = cats.filter(c => c.originalName === null).map(c => c.name.trim());
    // Build final indents keyed by final names
    const finalIndents = {};
    names.forEach(name => {
      const level = catIndents[name] || 0;
      if (level > 0) finalIndents[name] = level;
    });
    onSave({ finalOrder: names, renames, deletions, additions, indents: finalIndents });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 16, fontWeight: 500 }}>{title}</div>
      <div style={{ fontSize: 12, color: "#666663" }}>{description}</div>
      {cats.map((cat, idx) => {
        const cc = palette[idx % palette.length];
        const isOver = dragOverIdx === idx && dragIdx !== idx;
        const indent = catIndents[cat.name] || 0;
        return (
          <div key={cat.originalName || `new-${idx}`}>
            {isOver && dragIdx !== null && dragIdx > idx && (
              <div style={{ height: 2, background: "#85B7EB", borderRadius: 1, margin: "2px 0" }} />
            )}
            <div data-catwin-row={idx}
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 0",
                paddingLeft: hasIndents ? indent * 20 : 0,
                background: dragIdx === idx ? "#f2f1ee" : "transparent", borderRadius: 6, transition: "background 0.1s, padding-left 0.15s" }}>
              <span onPointerDown={e => startRowDrag(e, idx)} style={{ fontSize: 16, lineHeight: 1, color: "#999996", cursor: "grab", padding: "4px 6px", userSelect: "none", flexShrink: 0, touchAction: "none" }} title="Drag to reorder" data-drag-handle>&#10303;</span>
              <span style={{ width: 12, height: 12, borderRadius: "50%", background: cc.text, flexShrink: 0 }} />
              <input value={cat.name} onChange={e => renameCat(idx, e.target.value)} style={{ flex: 1, fontSize: 14, padding: "6px 10px" }} />
              {hasIndents && (
                <div style={{ display: "flex", gap: 1, flexShrink: 0 }}>
                  <button onClick={() => setIndent(cat.name, indent - 1)} disabled={indent === 0} style={{
                    fontSize: 12, lineHeight: 1, padding: "2px 5px", border: "none", background: "transparent",
                    color: indent === 0 ? "#DDD7CC" : "#999996", cursor: indent === 0 ? "default" : "pointer",
                  }} title="Outdent">&#8592;</button>
                  <button onClick={() => setIndent(cat.name, indent + 1)} disabled={indent >= 2} style={{
                    fontSize: 12, lineHeight: 1, padding: "2px 5px", border: "none", background: "transparent",
                    color: indent >= 2 ? "#DDD7CC" : "#999996", cursor: indent >= 2 ? "default" : "pointer",
                  }} title="Indent">&#8594;</button>
                </div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: 0, flexShrink: 0 }}>
                <button onClick={() => moveCat(idx, idx - 1)} disabled={idx === 0} style={{
                  fontSize: 9, lineHeight: 1, padding: "1px 4px", border: "none", background: "transparent",
                  color: idx === 0 ? "#DDD7CC" : "#999996", cursor: idx === 0 ? "default" : "pointer" }} title="Move up">&#9650;</button>
                <button onClick={() => moveCat(idx, idx + 1)} disabled={idx === cats.length - 1} style={{
                  fontSize: 9, lineHeight: 1, padding: "1px 4px", border: "none", background: "transparent",
                  color: idx === cats.length - 1 ? "#DDD7CC" : "#999996", cursor: idx === cats.length - 1 ? "default" : "pointer" }} title="Move down">&#9660;</button>
              </div>
              <button onClick={() => removeCat(idx)} style={{ fontSize: 16, lineHeight: 1, padding: "4px 8px", border: "none", background: "transparent", color: "#999996", cursor: "pointer" }}
                onMouseEnter={e => { e.currentTarget.style.color = "#A32D2D"; e.currentTarget.style.background = "#FCEBEB"; e.currentTarget.style.borderRadius = "4px"; }}
                onMouseLeave={e => { e.currentTarget.style.color = "#999996"; e.currentTarget.style.background = "transparent"; }}
                title="Remove category">&times;</button>
            </div>
            {isOver && dragIdx !== null && dragIdx < idx && (
              <div style={{ height: 2, background: "#85B7EB", borderRadius: 1, margin: "2px 0" }} />
            )}
          </div>
        );
      })}
      <div style={{ display: "flex", alignItems: "center", gap: 8, paddingLeft: 20 }}>
        <span style={{ width: 12, height: 12, borderRadius: "50%", background: "#DDD7CC", flexShrink: 0 }} />
        <input ref={newRef} placeholder="New category name..." value={newCat}
          onChange={e => { setNewCat(e.target.value); setError(""); }}
          onKeyDown={e => { if (e.key === "Enter") addCat(); }}
          style={{ flex: 1, fontSize: 14, padding: "6px 10px" }} />
        <button onClick={addCat} style={{ fontSize: 12, padding: "4px 10px", background: "#E6F1FB", color: "#185FA5", borderColor: "#85B7EB" }}>Add</button>
      </div>
      {error && <div style={{ fontSize: 12, color: "#A32D2D" }}>{error}</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
        <button onClick={onClose}>Cancel</button>
        <button onClick={handleSave} style={{ background: "#E6F1FB", color: "#185FA5", borderColor: "#85B7EB" }}>Save changes</button>
      </div>
    </div>
  );
}

// ─── FORM COMPONENTS ─────────────────────────────────────────────

// Convert a week's Monday string + day name into the actual YYYY-MM-DD date.
function dayToDateStr(mondayStr, dayName) {
  if (!mondayStr) return "";
  const idx = DAYS.indexOf(dayName);
  if (idx === -1) return mondayStr;
  const [y, m, d] = mondayStr.split("-").map(Number);
  const date = new Date(y, m - 1, d + idx);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// Convert an actual YYYY-MM-DD date into { mondayStr, dayName }.
function dateStrToDayInfo(dateStr) {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const dow = date.getDay();
  const dayName = DAYS[dow === 0 ? 6 : dow - 1];
  const diff = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(date);
  monday.setDate(date.getDate() + diff);
  const mondayStr = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
  return { mondayStr, dayName };
}

function ScheduleItemForm({ item, dayKey, viewingMonday, onSave, onSaveOverride, onRevertOverride, onCancel, onDelete, onSkip, isSkipped, isRecurring, hasOverride }) {
  const [editScope, setEditScope] = useState(hasOverride ? "week" : "week");
  const [time, setTime] = useState(item?.time || "");
  const [endTime, setEndTime] = useState(item?.endTime || "");
  const [text, setText] = useState(item?.text || "");
  const [notes, setNotes] = useState(item?.notes || "");
  const [day, setDay] = useState(dayKey || "Mon");
  const [recurrence, setRecurrence] = useState(item?.recurrence || "none");
  const [category, setCategory] = useState(item?.category || "Personal");
  const [excludeFromTasks, setExcludeFromTasks] = useState(item?.excludeFromTasks || false);
  const [generateTask, setGenerateTask] = useState(item?.generateTask || false);
  const [endDate, setEndDate] = useState(item?.endDate || "");
  const saveBtnRef = useRef(null);
  const eventRootRef = useRef(null);
  useEnterToSave(eventRootRef, saveBtnRef);
  // Full date for one-time events — lets the user move it to any day/week
  const [eventDateStr, setEventDateStr] = useState(
    item && item.recurrence === "none"
      ? dayToDateStr(item.eventDate || viewingMonday, dayKey || "Mon")
      : ""
  );
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  const showsAsSession = text.toLowerCase().includes("session") && category === "Client";
  const autoGenerates = showsAsSession && !excludeFromTasks;
  const isWeekScope = isRecurring && editScope === "week";
  return (
    <div ref={eventRootRef} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 16, fontWeight: 500 }}>{item ? "Edit event" : "New event"}</div>
      {item && isRecurring && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, color: "#666663" }}>Editing:</span>
          {["week", "all"].map(scope => (
            <button key={scope} onClick={() => setEditScope(scope)} style={{
              fontSize: 12, padding: "4px 10px",
              background: editScope === scope ? "#E6F1FB" : "transparent",
              color: editScope === scope ? "#185FA5" : "#666663",
              borderColor: editScope === scope ? "#85B7EB" : undefined,
            }}>{scope === "week" ? "This week" : "All weeks"}</button>
          ))}
          {hasOverride && (
            <button data-action="" onClick={onRevertOverride} style={{
              fontSize: 12, padding: "3px 8px", marginLeft: "auto",
              background: "transparent", color: "#999996", borderColor: "#DDD7CC",
            }}
              onMouseEnter={e => { e.currentTarget.style.color = "#854F0B"; e.currentTarget.style.background = "#FAEEDA"; }}
              onMouseLeave={e => { e.currentTarget.style.color = "#999996"; e.currentTarget.style.background = "transparent"; }}
            >Revert</button>
          )}
        </div>
      )}
      {isWeekScope && (
        <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, color: "#666663", marginRight: 2 }}>Day:</span>
          {DAYS.map(d => (
            <button key={d} onClick={() => setDay(d)} style={{
              fontSize: 12, padding: "3px 8px",
              background: day === d ? "#E6F1FB" : "transparent",
              color: day === d ? "#185FA5" : "#666663",
              borderColor: day === d ? "#85B7EB" : undefined,
            }}>{d}</button>
          ))}
        </div>
      )}
      {item && !isRecurring && recurrence === "none" && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 13, color: "#666663" }}>Date:</span>
          <input type="date" value={eventDateStr} onChange={e => setEventDateStr(e.target.value)}
            style={{ fontSize: 13, padding: "4px 8px" }} />
          {eventDateStr && (() => {
            const info = dateStrToDayInfo(eventDateStr);
            return info ? <span style={{ fontSize: 12, color: "#999996" }}>{info.dayName}</span> : null;
          })()}
        </div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <input ref={inputRef} placeholder="Start (e.g. 9:00am)" value={time} onChange={e => setTime(e.target.value)} style={{ flex: 1 }} />
        <input placeholder="End (optional)" value={endTime} onChange={e => setEndTime(e.target.value)} style={{ flex: 1 }} />
      </div>
      <input placeholder="Description" value={text} onChange={e => setText(e.target.value)} />
      <input placeholder="Notes (Zoom link, address, etc.)" value={notes} onChange={e => setNotes(e.target.value)}
        style={{ fontSize: 13, color: "#666663" }} />
      {notes && linkSegments(notes).some(p => p.type !== "text") && (
        <div style={{ fontSize: 12, padding: "4px 0" }}>
          {linkSegments(notes).filter(p => p.type !== "text").map((p, i) => (
            <a key={i} href={p.type === "url" ? urlHref(p.value) : mapsUrl(p.value)} target="_blank" rel="noopener noreferrer"
              title={p.type === "address" ? "Open in Google Maps" : undefined}
              style={{ color: "#185FA5", textDecoration: "underline", display: "block", marginBottom: 2, wordBreak: "break-all" }}
            >{p.type === "address" ? `📍 ${p.value}` : (p.value.length > 60 ? p.value.slice(0, 57) + "..." : p.value)}</a>
          ))}
        </div>
      )}
      {!isWeekScope && (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ fontSize: 13, color: "#666663" }}>Type:</span>
          {EVENT_CATEGORIES.map(c => {
            const cc = EVENT_CAT_COLORS[c];
            return (
              <button key={c} onClick={() => setCategory(c)} style={{
                fontSize: 12, padding: "4px 10px",
                background: category === c ? cc.light : "transparent",
                color: category === c ? cc.text : "#666663",
                borderColor: category === c ? cc.text : undefined,
              }}>{c}</button>
            );
          })}
        </div>
      )}
      {!isWeekScope && (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ fontSize: 13, color: "#666663" }}>Repeats:</span>
          {RECURRENCE_OPTIONS.map(r => (
            <button key={r} onClick={() => setRecurrence(r)} style={{
              fontSize: 12, padding: "4px 10px",
              background: recurrence === r ? "#E6F1FB" : "transparent",
              color: recurrence === r ? "#185FA5" : "#666663",
              borderColor: recurrence === r ? "#85B7EB" : undefined,
            }}>{r === "none" ? "One-time" : r === "weekly" ? "Weekly" : "Biweekly"}</button>
          ))}
        </div>
      )}
      {!isWeekScope && (recurrence !== "none" || (item && item.recurrence !== "none")) && (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ fontSize: 13, color: "#666663" }}>Ends after:</span>
          <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
            style={{ fontSize: 13, padding: "4px 8px", color: endDate ? "#2B2B2B" : "#999996" }} />
          {!endDate && viewingMonday && (
            <button onClick={() => setEndDate(viewingMonday)} style={{
              fontSize: 12, padding: "3px 8px",
              background: "transparent", color: "#999996", borderColor: "#DDD7CC",
            }}
              onMouseEnter={e => { e.currentTarget.style.color = "#854F0B"; e.currentTarget.style.background = "#FAEEDA"; }}
              onMouseLeave={e => { e.currentTarget.style.color = "#999996"; e.currentTarget.style.background = "transparent"; }}
            >End after this week</button>
          )}
          {endDate && (
            <button onClick={() => setEndDate("")} style={{
              fontSize: 12, padding: "3px 8px",
              background: "transparent", color: "#999996", border: "none", cursor: "pointer",
            }}>✕</button>
          )}
        </div>
      )}
      {false && !isWeekScope && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#666663", cursor: "pointer" }}>
            <input type="checkbox" checked={generateTask || autoGenerates} onChange={e => {
              if (autoGenerates) {
                // If auto-detected, checking off means exclude
                setExcludeFromTasks(!excludeFromTasks);
              } else {
                setGenerateTask(e.target.checked);
              }
            }} />
            Generate weekly task
            {autoGenerates && !excludeFromTasks && <span style={{ fontSize: 12, color: "#999996" }}>(auto — Client session)</span>}
          </label>
        </div>
      )}
      {isWeekScope && (
        <div style={{ fontSize: 12, color: "#999996", fontStyle: "italic" }}>
          Changes apply to this week only. Category and recurrence can only be changed when editing all weeks.
        </div>
      )}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
        {item && onDelete && !isWeekScope && <button data-action="" onClick={onDelete} style={{ color: "#A32D2D", borderColor: "#F09595", marginRight: "auto" }}>Delete</button>}
        {item && isRecurring && onSkip && (
          <button data-action="" onClick={onSkip} style={{
            fontSize: 12, padding: "4px 10px", marginRight: item && onDelete && !isWeekScope ? 0 : "auto",
            background: isSkipped ? "#EAF3DE" : "#FAEEDA",
            color: isSkipped ? "#3B6D11" : "#854F0B",
            borderColor: isSkipped ? "#C0DD97" : "#FAC775",
          }}>{isSkipped ? "Unskip this week" : "Skip this week"}</button>
        )}
        <button data-action="" onClick={onCancel}>Cancel</button>
        <button onClick={() => {
          if (!text.trim()) return;
          if (isWeekScope) {
            onSaveOverride({ time, endTime, text, notes, day });
          } else {
            const payload = { time, endTime, text, notes, recurrence, category, excludeFromTasks, generateTask, endDate: endDate || undefined };
            // For one-time events, a changed date may move it to a different day/week
            if (recurrence === "none" && eventDateStr) payload.newDate = eventDateStr;
            onSave(payload);
          }
        }} ref={saveBtnRef} style={{ background: "#E6F1FB", color: "#185FA5", borderColor: "#85B7EB" }}>Save</button>
      </div>
    </div>
  );
}

const TODO_COLORS = [
  { name: "none", color: "#2B2B2B", label: "Default" },
  { name: "red", color: "#A32D2D", label: "Red" },
  { name: "orange", color: "#9A5B13", label: "Orange" },
  { name: "green", color: "#2D7A2D", label: "Green" },
  { name: "blue", color: "#185FA5", label: "Blue" },
  { name: "purple", color: "#534AB7", label: "Purple" },
  { name: "teal", color: "#1A7A7A", label: "Teal" },
];

// Enter saves the window from wherever the focus is — a text box, a day or
// colour button you just clicked, a checkbox — except in a multi-line box or
// on the Cancel / Delete / Skip buttons themselves.
function useEnterToSave(rootRef, saveBtnRef) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const t = e.target;
      const root = rootRef.current;
      if (!root || !saveBtnRef.current) return;
      const inside = root.contains(t) || t === document.body || t === document.documentElement || (t.closest && t.closest('div[style*="position: fixed"]') && t.closest('div[style*="position: fixed"]').contains(root));
      if (!inside) return;
      if (t.tagName === "TEXTAREA" || t.isContentEditable) return;
      if (t.tagName === "BUTTON" && t.dataset.action !== undefined) return;   // Cancel / Delete / Skip keep their own Enter
      e.preventDefault();
      e.stopPropagation();
      saveBtnRef.current.click();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps
}

function TodoItemForm({ item, onSave, onCancel, onDelete, categories, viewingMonday, allowLater }) {
  const formRootRef = useRef(null);
  const todoSaveRef = useRef(null);
  useEnterToSave(formRootRef, todoSaveRef);
  const [text, setText] = useState(item?.text || "");
  const [bold, setBold] = useState(item?.bold || false);
  const [color, setColor] = useState(item?.color || "none");
  const [plannedDay, setPlannedDay] = useState(item?.plannedDay || "");
  // The week the plan applies to — defaults to the item's existing planned week,
  // otherwise the week currently being viewed.
  const [plannedWeek, setPlannedWeek] = useState(item?.plannedWeek || viewingMonday);
  const [category, setCategory] = useState(item?._moveTarget || "");
  const [completed, setCompleted] = useState(false);
  const [later, setLater] = useState(!!item?.later);
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current?.focus(); }, []);

  const shiftWeek = (delta) => {
    const [y, m, d] = plannedWeek.split("-").map(Number);
    const dt = new Date(y, m - 1, d + delta * 7);
    setPlannedWeek(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
  };
  const weekLabel = (() => {
    if (plannedWeek === viewingMonday) return "this week";
    const [y1, m1, d1] = viewingMonday.split("-").map(Number);
    const [y2, m2, d2] = plannedWeek.split("-").map(Number);
    const diffWeeks = Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / (1000 * 60 * 60 * 24 * 7));
    if (diffWeeks === 1) return "next week";
    if (diffWeeks === -1) return "last week";
    return `${diffWeeks > 0 ? "+" : ""}${diffWeeks}w`;
  })();
  const plannedDateLabel = plannedDay ? dayToDateStr(plannedWeek, plannedDay).slice(5).replace("-", "/") : "";

  const buildPayload = () => ({ text, bold, color, plannedDay, plannedWeek, moveTarget: category, completed, later: allowLater ? later : undefined });

  return (
    <div ref={formRootRef} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 16, fontWeight: 500 }}>{item ? "Edit item" : "New item"}</div>
      <input ref={inputRef} placeholder="What needs doing?" value={text} onChange={e => setText(e.target.value)}
 />
      {item && (
        <label style={{
          display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer",
          padding: "8px 10px", borderRadius: 8,
          background: completed ? "#EAF3DE" : "#FFFDFA",
          border: completed ? "1px solid #C0DD97" : "1px solid #DDD7CC",
          color: completed ? "#3B6D11" : "#666663",
          transition: "background 0.1s, border-color 0.1s",
        }}>
          <input type="checkbox" checked={completed} onChange={e => setCompleted(e.target.checked)} style={{ cursor: "pointer" }} />
          Mark completed
          {completed && <span style={{ fontSize: 12, color: "#666663" }}>— moves to Done on save</span>}
        </label>
      )}
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#666663", cursor: "pointer" }}>
          <input type="checkbox" checked={bold} onChange={e => setBold(e.target.checked)} /> Bold
        </label>
        {allowLater && (
          <label title="Park it in this category's Later folder" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#666663", cursor: "pointer" }}>
            <input type="checkbox" checked={later} onChange={e => setLater(e.target.checked)} /> Later
          </label>
        )}
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          {TODO_COLORS.map(c => (
            <button key={c.name} onClick={() => setColor(c.name)} title={c.label} style={{
              width: 18, height: 18, borderRadius: "50%", border: color === c.name ? "2px solid #2B2B2B" : "1.5px solid #DDD7CC",
              background: c.name === "none" ? "#FFFDFA" : c.color, cursor: "pointer", padding: 0,
              opacity: color === c.name ? 1 : 0.6,
              transition: "opacity 0.1s, border-color 0.1s",
            }}
              onMouseEnter={e => e.currentTarget.style.opacity = "1"}
              onMouseLeave={e => { if (color !== c.name) e.currentTarget.style.opacity = "0.6"; }}
            />
          ))}
        </div>
        {item && categories && (
          <select value={category} onChange={e => setCategory(e.target.value)} style={{ fontSize: 13, padding: "4px 8px" }}>
            <option value="">Move to...</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
      </div>
      <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: "#666663", marginRight: 2 }}>Plan for:</span>
        {DAYS.map(d => (
          <button key={d} onClick={() => setPlannedDay(plannedDay === d ? "" : d)} style={{
            fontSize: 12, padding: "3px 7px",
            background: plannedDay === d ? "#EAF3DE" : "transparent",
            color: plannedDay === d ? "#3B6D11" : "#999996",
            borderColor: plannedDay === d ? "#C0DD97" : "#DDD7CC",
            cursor: "pointer",
          }}>{d}</button>
        ))}
        {plannedDay && (
          <button onClick={() => setPlannedDay("")} title="Clear plan" style={{
            fontSize: 12, padding: "3px 6px", border: "none", background: "transparent",
            color: "#999996", cursor: "pointer",
          }}>✕</button>
        )}
      </div>
      {plannedDay && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", paddingLeft: 2 }}>
          <span style={{ fontSize: 12, color: "#666663" }}>Week:</span>
          <button onClick={() => shiftWeek(-1)} title="Previous week" style={{
            fontSize: 13, padding: "2px 8px", border: "1px solid #DDD7CC",
            background: "transparent", color: "#666663", cursor: "pointer", borderRadius: 4, lineHeight: 1.3,
          }}>&#8592;</button>
          <span style={{ fontSize: 12, color: "#3B6D11", background: "#EAF3DE", padding: "3px 10px", borderRadius: 10, whiteSpace: "nowrap" }}>
            {plannedDay} {plannedDateLabel} <span style={{ color: "#666663" }}>({weekLabel})</span>
          </span>
          <button onClick={() => shiftWeek(1)} title="Next week" style={{
            fontSize: 13, padding: "2px 8px", border: "1px solid #DDD7CC",
            background: "transparent", color: "#666663", cursor: "pointer", borderRadius: 4, lineHeight: 1.3,
          }}>&#8594;</button>
          {plannedWeek !== viewingMonday && (
            <button onClick={() => setPlannedWeek(viewingMonday)} style={{
              fontSize: 12, padding: "3px 8px", background: "transparent",
              color: "#999996", borderColor: "#DDD7CC", cursor: "pointer",
            }}>Reset</button>
          )}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
        {item && onDelete && <button data-action="" onClick={onDelete} style={{ color: "#A32D2D", borderColor: "#F09595", marginRight: "auto" }}>Delete</button>}
        <button data-action="" onClick={onCancel}>Cancel</button>
        <button ref={todoSaveRef} onClick={() => { if (text.trim()) onSave(buildPayload()); }} style={{ background: "#E6F1FB", color: "#185FA5", borderColor: "#85B7EB" }}>Save</button>
      </div>
    </div>
  );
}

// Entries store `title` only when there is one
function withTitle(entry, title) {
  const t = (title || "").trim();
  const out = { ...entry };
  if (t) out.title = t; else delete out.title;
  return out;
}
// When a Library page is renamed, rewrite [[Old Title]] → [[New Title]] everywhere
// (unless another page still has the old title).
// Deleting a page removes the ⌘K links that pointed at it
function dropLinksToPage(d, pageId) {
  if (!(d.links || []).some(l => l.pageId === pageId)) return d;
  return { ...d, links: d.links.filter(l => l.pageId !== pageId) };
}

function renameLinks(d, oldTitle, newTitle, selfId) {
  if ((d.links || []).some(l => l.pageId === selfId && normTitle(l.term) === normTitle(oldTitle))) {
    d = { ...d, links: d.links.map(l => (l.pageId === selfId && normTitle(l.term) === normTitle(oldTitle) ? { ...l, term: newTitle } : l)) };
  }
  const taken = Object.values(d.library || {}).some(list => list.some(e => e.id !== selfId && normTitle(e.title) === normTitle(oldTitle)));
  if (taken) return d;
  const fix = (e) => (e.text && linkRegexFor(oldTitle).test(e.text) ? { ...e, text: e.text.replace(linkRegexFor(oldTitle), `[[${newTitle}]]`) } : e);
  const library = {};
  Object.entries(d.library || {}).forEach(([c, list]) => { library[c] = list.map(fix); });
  const notes = {};
  Object.entries(d.notes || {}).forEach(([wk, cats]) => {
    notes[wk] = {};
    Object.entries(cats || {}).forEach(([c, list]) => { notes[wk][c] = (list || []).map(fix); });
  });
  return { ...d, library, notes };
}

const titleInputStyle = {
  flex: 1, minWidth: 0, fontSize: 22, fontWeight: 600, color: "#2B2B2B",
  border: "none", borderBottom: "1px solid #e4e3df", borderRadius: 0,
  background: "transparent", padding: "4px 0", outline: "none", fontFamily: "inherit",
};

// ─── RICH TEXT ⇄ PLAIN TEXT ──────────────────────────────────────
// Notes are still saved as plain text, so search, cards, export, to-dos and
// links keep working. The editor converts on the way in and out:
//   **bold**   __underline__   # Heading (## / ###)
//   - bullet   1. numbered     - [ ] task / - [x] done   (2 spaces per nesting level)
const LIST_LINE_RE = /^( *)(?:([-*•])\s+(?:\[([ xX])\]\s+)?|(\d+)[.)]\s+)(.*)$/;
const HEADING_RE = /^(#{1,3})\s+(.*)$/;
const RULE_RE = /^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/;   // a line of just --- is a horizontal line

// Word sizes:  {-small-}   {+bigger+}   {++biggest++}
const SIZE_OPEN = { "-1": "{-", "1": "{+", "2": "{++" };
const SIZE_CLOSE = { "-1": "-}", "1": "+}", "2": "++}" };
const SIZE_EM = { "-1": "0.85em", "1": "1.3em", "2": "1.7em" };
const SIZE_LEVEL = { "-": -1, "+": 1, "++": 2 };
const SIZE_RE_SRC = "\\{(\\+\\+|\\+|-)(.+?)\\1\\}";
const stripSizes = (str) => (str || "").replace(new RegExp(SIZE_RE_SRC, "g"), "$2");

function inlineToNodes(str, marks = []) {
  const out = [];
  const re = new RegExp("\\*\\*(.+?)\\*\\*|__(.+?)__|" + SIZE_RE_SRC.replace("\\1", "\\3"), "g");
  let last = 0, m;
  const has = (t) => marks.some(x => (x.type || x) === t);
  const pushText = (t) => { if (t) out.push(marks.length ? { type: "text", text: t, marks: marks.map(x => (typeof x === "string" ? { type: x } : x)) } : { type: "text", text: t }); };
  while ((m = re.exec(str)) !== null) {
    pushText(str.slice(last, m.index));
    if (m[1] !== undefined) out.push(...inlineToNodes(m[1], has("bold") ? marks : [...marks, "bold"]));
    else if (m[2] !== undefined) out.push(...inlineToNodes(m[2], has("underline") ? marks : [...marks, "underline"]));
    else out.push(...inlineToNodes(m[4], [...marks.filter(x => (x.type || x) !== "wordSize"), { type: "wordSize", attrs: { level: SIZE_LEVEL[m[3]] } }]));
    last = re.lastIndex;
  }
  pushText(str.slice(last));
  return out;
}
const para = (str) => {
  const content = inlineToNodes(str);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
};

function parseListLine(line) {
  const m = line.match(LIST_LINE_RE);
  if (!m) return null;
  const indent = m[1].length;
  if (m[4] !== undefined) return { indent, type: "orderedList", num: Number(m[4]), body: m[5] };
  if (m[3] !== undefined) return { indent, type: "taskList", checked: m[3].toLowerCase() === "x", body: m[5] };
  return { indent, type: "bulletList", body: m[5] };
}

// Build one list (and its nested lists) from items[i…] at the given indent
function buildList(items, i, indent) {
  const type = items[i].type;
  const list = { type, content: [] };
  if (type === "orderedList" && items[i].num !== 1) list.attrs = { start: items[i].num };
  while (i < items.length && items[i].indent >= indent) {
    const it = items[i];
    if (it.indent > indent) {
      // deeper: nest under the previous item (or start an item to hold it)
      let parent = list.content[list.content.length - 1];
      if (!parent) { parent = { type: type === "taskList" ? "taskItem" : "listItem", content: [para("")] }; if (type === "taskList") parent.attrs = { checked: false }; list.content.push(parent); }
      const [child, next] = buildList(items, i, it.indent);
      parent.content.push(child);
      i = next;
      continue;
    }
    if (it.type !== type) break;
    const node = { type: type === "taskList" ? "taskItem" : "listItem", content: [para(it.body)] };
    if (type === "taskList") node.attrs = { checked: !!it.checked };
    list.content.push(node);
    i++;
  }
  return [list, i];
}

function textToDoc(text) {
  const lines = (text || "").split("\n");
  const content = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (parseListLine(line)) {
      const items = [];
      while (i < lines.length) {
        const it = parseListLine(lines[i]);
        if (!it) break;
        items.push(it);
        i++;
      }
      // normalise: the first item's indent is the base level
      const base = items[0].indent;
      items.forEach(it => { it.indent = Math.max(0, it.indent - base); });
      let j = 0;
      while (j < items.length) {
        const [list, next] = buildList(items, j, items[j].indent);
        content.push(list);
        j = next;
      }
      continue;
    }
    if (RULE_RE.test(line)) { content.push({ type: "horizontalRule" }); i++; continue; }
    const h = line.match(HEADING_RE);
    if (h) {
      const inner = inlineToNodes(h[2]);
      content.push(inner.length ? { type: "heading", attrs: { level: h[1].length }, content: inner } : { type: "heading", attrs: { level: h[1].length } });
    } else {
      content.push(para(line));
    }
    i++;
  }
  if (!content.length) content.push({ type: "paragraph" });
  return { type: "doc", content };
}

function inlineToText(nodes) {
  let out = "";
  let open = [];  // stack of open marks, outermost first
  // keys: "bold", "underline", "size:<level>"
  const OPEN = (k) => k === "bold" ? "**" : k === "underline" ? "__" : SIZE_OPEN[k.slice(5)];
  const CLOSE = (k) => k === "bold" ? "**" : k === "underline" ? "__" : SIZE_CLOSE[k.slice(5)];
  const keyOf = (m) => m.type === "bold" || m.type === "underline" ? m.type
    : m.type === "wordSize" && SIZE_OPEN[String(m.attrs?.level)] ? "size:" + m.attrs.level : null;
  (nodes || []).forEach(n => {
    if (n.type === "hardBreak") { while (open.length) out += CLOSE(open.pop()); out += "\n"; return; }
    if (n.type !== "text") return;
    // size goes outermost so {+**big bold**+} round-trips
    const want = (n.marks || []).map(keyOf).filter(Boolean).sort((a, b) => (b.startsWith("size") ? 1 : 0) - (a.startsWith("size") ? 1 : 0));
    let keep = 0;
    while (keep < open.length && want.includes(open[keep])) keep++;
    while (open.length > keep) out += CLOSE(open.pop());
    want.forEach(t => { if (!open.includes(t)) { out += OPEN(t); open.push(t); } });
    out += n.text;
  });
  while (open.length) out += CLOSE(open.pop());
  return out;
}

function listToLines(list, indent, lines) {
  const pad = "  ".repeat(indent);
  let num = list.attrs?.start ?? 1;
  (list.content || []).forEach(item => {
    const marker = list.type === "orderedList" ? `${num++}. `
      : list.type === "taskList" ? (item.attrs?.checked ? "- [x] " : "- [ ] ")
      : "- ";
    let first = true;
    (item.content || []).forEach(child => {
      if (child.type === "bulletList" || child.type === "orderedList" || child.type === "taskList") {
        if (first) { lines.push(pad + marker); first = false; }
        listToLines(child, indent + 1, lines);
      } else {
        const t = inlineToText(child.content);
        if (first) { lines.push(pad + marker + t); first = false; }
        else lines.push(pad + "  " + t);
      }
    });
    if (first) lines.push(pad + marker);
  });
}

function docToText(doc) {
  const lines = [];
  (doc.content || []).forEach(node => {
    if (node.type === "heading") lines.push("#".repeat(node.attrs?.level || 1) + " " + inlineToText(node.content));
    else if (node.type === "horizontalRule") lines.push("---");
    else if (node.type === "bulletList" || node.type === "orderedList" || node.type === "taskList") listToLines(node, 0, lines);
    else lines.push(inlineToText(node.content));
  });
  return lines.join("\n");
}

// ─── RICH EDITOR ─────────────────────────────────────────────────
const RICH_CSS = `
.rt-editor { outline: none; font-size: var(--rt-size, 15px); line-height: 1.6; color: #2B2B2B; min-height: 100%; white-space: pre-wrap; overflow-wrap: break-word; }
.rt-editor p { margin: 0; }
.rt-editor h1 { font-size: 1.47em; font-weight: 650; line-height: 1.3; margin: 12px 0 4px; }
.rt-editor h2 { font-size: 1.2em; font-weight: 650; line-height: 1.35; margin: 10px 0 2px; }
.rt-editor h3 { font-size: 1.07em; font-weight: 650; line-height: 1.4; margin: 8px 0 2px; }
.rt-editor hr { border: none; border-top: 1px solid #c9c7c0; margin: 12px 0; cursor: pointer; }
.rt-editor hr.ProseMirror-selectednode { border-top-color: #378ADD; }
.rt-editor > :first-child { margin-top: 0; }
.rt-editor ul, .rt-editor ol { margin: 2px 0; padding-left: 1.5em; }
.rt-editor li > p { margin: 0; }
.rt-editor ul[data-type="taskList"] { list-style: none; padding-left: 0.15em; }
.rt-editor ul[data-type="taskList"] li { display: flex; align-items: flex-start; gap: 0.5em; }
.rt-editor ul[data-type="taskList"] li > label { flex: 0 0 auto; user-select: none; padding-top: 0.22em; }
.rt-editor ul[data-type="taskList"] li > div { flex: 1 1 auto; min-width: 0; }
.rt-editor ul[data-type="taskList"] li[data-checked="true"] > div > p { color: #999996; text-decoration: line-through; }
.rt-editor ul[data-type="taskList"] input[type="checkbox"] { width: 14px; height: 14px; cursor: pointer; }
.rt-editor .wiki-link { color: #185FA5; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.rt-editor .wiki-missing { color: #888885; text-decoration-style: dashed; }
.rt-editor .web-link { color: #185FA5; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; word-break: break-all; }
.rt-editor p.is-editor-empty:first-child::before { content: attr(data-placeholder); color: #b4b2a9; float: left; height: 0; pointer-events: none; }
`;

// [[links]] are plain text in the document; this draws them as links and
// makes them clickable (click = open here, ⌘-click = separate window,
// Alt-click = put the cursor inside to edit the words).
const wikiKey = new PluginKey("wikiLinks");
function buildWikiDecos(doc, getOpts) {
  const decos = [];
  const exists = getOpts().linkExists;
  const autoLinks = getOpts().autoLinks || [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const text = node.textBetween(0, node.content.size, undefined, "\ufffc");
    // web addresses and street addresses (→ Google Maps)
    let off = 0;
    linkSegments(text).forEach(seg => {
      if (seg.type !== "text") {
        const href = seg.type === "url" ? urlHref(seg.value) : mapsUrl(seg.value);
        decos.push(Decoration.inline(pos + 1 + off, pos + 1 + off + seg.value.length, {
          class: "web-link", "data-href": href,
          title: (seg.type === "url" ? "Click to open in a new tab" : "Click to open in Google Maps") + " · Alt-click: edit the text",
        }));
      }
      off += seg.value.length;
    });
    findAutoLinks(text, autoLinks).forEach(h => {
      decos.push(Decoration.inline(pos + 1 + h.start, pos + 1 + h.end, {
        class: h.link.exists ? "wiki-link" : "wiki-link wiki-missing",
        "data-link-id": h.link.id,
        title: h.link.exists ? "Click to open · ⌘-click: separate window · Alt-click: edit the words · ⌘K: unlink here" : "Click to create this page · Alt-click: edit the words",
      }));
    });
    for (const m of text.matchAll(WIKI_RE)) {
      const title = m[1].trim();
      const from = pos + 1 + m.index;
      const ok = exists ? exists(title) : true;
      decos.push(Decoration.inline(from, from + m[0].length, {
        class: ok ? "wiki-link" : "wiki-link wiki-missing",
        "data-wiki": title,
        title: ok ? "Click to open · ⌘-click: separate window · Alt-click: edit the words" : "Click to create this page · Alt-click: edit the words",
      }));
    }
    return false;
  });
  return DecorationSet.create(doc, decos);
}
function wikiLinkExtension(getOpts) {
  const hit = (event) => {
    if (event.altKey || event.shiftKey || !event.target || !event.target.closest) return null;
    const el = event.target.closest("[data-wiki], [data-link-id], [data-href]");
    if (el && !el.hasAttribute("data-href") && !getOpts().onLinkClick) return null;
    return el;
  };
  return Extension.create({
    name: "wikiLinks",
    addProseMirrorPlugins() {
      return [new Plugin({
        key: wikiKey,
        state: {
          init: (_, state) => buildWikiDecos(state.doc, getOpts),
          apply: (tr, old, _o, next) => (tr.docChanged || tr.getMeta(wikiKey) ? buildWikiDecos(next.doc, getOpts) : old),
        },
        props: {
          decorations: (state) => wikiKey.getState(state),
          handleDOMEvents: {
            mousedown: (view, event) => { if (!hit(event)) return false; event.preventDefault(); return true; },
            click: (view, event) => {
              const el = hit(event);
              if (!el) return false;
              event.preventDefault();
              const nw = event.metaKey || event.ctrlKey;
              if (el.hasAttribute("data-href")) { window.open(el.getAttribute("data-href"), "_blank", "noopener,noreferrer"); return true; }
              if (el.hasAttribute("data-link-id")) getOpts().onAutoLinkClick && getOpts().onAutoLinkClick(el.getAttribute("data-link-id"), nw);
              else getOpts().onLinkClick(el.getAttribute("data-wiki"), nw);
              return true;
            },
          },
        },
      })];
    },
  });
}

// ⌘K: on a [[bracket link]] → remove the brackets; on a linked word → stop
// linking it on this page; with words selected → make them a link.
// Returns true if it did something (otherwise ⌘K falls through to Search).
function handleLinkKey(view, opts) {
  const { state } = view;
  const { from, to, empty, $from, $to } = state.selection;
  if (!$from.sameParent($to) || !$from.parent.isTextblock) return false;
  const block = $from.parent, start = $from.start();
  const text = block.textBetween(0, block.content.size, undefined, "\ufffc");
  const a0 = from - start, b0 = to - start;
  for (const m of text.matchAll(WIKI_RE)) {
    const ms = m.index, me = ms + m[0].length;
    if (a0 >= ms && a0 <= me && b0 <= me) {
      view.dispatch(state.tr.delete(start + me - 2, start + me).delete(start + ms, start + ms + 2));
      return true;
    }
  }
  const auto = findAutoLinks(text, opts.autoLinks).find(h => a0 >= h.start && a0 <= h.end && b0 <= h.end);
  if (auto && opts.onUnlinkAuto) { opts.onUnlinkAuto(auto.link.id); return true; }
  if (empty || !opts.onCreateLink) return false;
  let a = a0, b = b0;
  while (a < b && /\s/.test(text[a])) a++;
  while (b > a && /\s/.test(text[b - 1])) b--;
  const sel = text.slice(a, b);
  if (!sel || /[\[\]\ufffc\n]/.test(sel) || sel.length > 80) return false;
  opts.onCreateLink(sel);
  return true;
}

// (old bracket-insert behaviour, kept for reference by tests)
function toggleWikiLinkInView(view) {
  const { state } = view;
  const { from, to, empty, $from, $to } = state.selection;
  if (!$from.sameParent($to) || !$from.parent.isTextblock) return false;
  const block = $from.parent, start = $from.start();
  const text = block.textBetween(0, block.content.size, undefined, "￼");
  const a0 = from - start, b0 = to - start;
  for (const m of text.matchAll(WIKI_RE)) {
    const ms = m.index, me = ms + m[0].length;
    if (a0 >= ms && a0 <= me && b0 <= me) {
      view.dispatch(state.tr.delete(start + me - 2, start + me).delete(start + ms, start + ms + 2));
      return true;
    }
  }
  if (empty) return false;
  let a = a0, b = b0;
  while (a < b && /\s/.test(text[a])) a++;
  while (b > a && /\s/.test(text[b - 1])) b--;
  const sel = text.slice(a, b);
  if (!sel || /[\[\]￼]/.test(sel)) return false;
  const tr = state.tr
    .insert(start + b, state.schema.text("]]"))     // brackets carry no bold/underline
    .insert(start + a, state.schema.text("[["));
  tr.setSelection(TextSelection.create(tr.doc, start + a + 2, start + b + 2));
  view.dispatch(tr);
  return true;
}

// Focus right away (Tiptap's own focus waits a frame, which drops the first
// keystrokes when you start typing the moment a note opens)
function focusEditorNow(ed, where) {
  if (!ed || ed.isDestroyed) return;
  ed.view.focus();
  const sel = where === "start" ? Selection.atStart(ed.state.doc) : Selection.atEnd(ed.state.doc);
  ed.view.dispatch(ed.state.tr.setSelection(sel).scrollIntoView());
}

// Plain-text value in, plain-text value out. `apiRef` gets toolbar actions.
// Bigger / smaller words. ⌘⇧. and ⌘⇧, step the selection up and down.
const WordSize = Mark.create({
  name: "wordSize",
  addAttributes() {
    return { level: { default: 1, parseHTML: el => Number(el.getAttribute("data-size")) || 1 } };
  },
  parseHTML() { return [{ tag: "span[data-size]" }]; },
  renderHTML({ HTMLAttributes }) {
    const lv = String(HTMLAttributes.level);
    return ["span", { "data-size": lv, style: `font-size:${SIZE_EM[lv] || "1em"}` }, 0];
  },
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-.": () => stepWordSize(this.editor, 1),
      "Mod-Shift-,": () => stepWordSize(this.editor, -1),
    };
  },
});
function stepWordSize(editor, delta) {
  if (!editor || editor.isDestroyed || editor.state.selection.empty) return false;
  const cur = Number(editor.getAttributes("wordSize").level) || 0;
  const next = Math.max(-1, Math.min(2, cur + delta));
  const c = editor.chain().focus();
  (next === 0 ? c.unsetMark("wordSize") : c.setMark("wordSize", { level: next })).run();
  return true;
}

function RichEditor({ value, onChange, onBlur, placeholder, autoFocus, apiRef, linkExists, onLinkClick, linkVersion, className, style,
  autoLinks, onAutoLinkClick, onCreateLink, onUnlinkAuto }) {
  const editorSize = useEditorSize();
  const optsRef = useRef({});
  optsRef.current = { linkExists, onLinkClick, onChange, onBlur, autoLinks, onAutoLinkClick, onCreateLink, onUnlinkAuto };
  const autoKey = (autoLinks || []).map(l => `${l.id}:${l.term}:${l.exists ? 1 : 0}`).join("|");
  const lastEmitted = useRef(value || "");
  const [extensions] = useState(() => [
    StarterKit.configure({
      codeBlock: false, code: false, blockquote: false,
      strike: false, italic: false, link: false,
      heading: { levels: [1, 2, 3] },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    WordSize,
    Placeholder.configure({ placeholder: placeholder || "Write your thoughts..." }),
    wikiLinkExtension(() => optsRef.current),
  ]);
  const editor = useEditor({
    extensions,
    content: textToDoc(value || ""),
    // Editors only appear after the planner has loaded in the browser, so
    // create them on the first render (no server rendering to worry about).
    immediatelyRender: typeof window !== "undefined",
    editorProps: {
      attributes: { class: "rt-editor", spellcheck: "true" },
      handleKeyDown: (view, event) => {
        if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k") {
          if (optsRef.current.onLinkClick && handleLinkKey(view, optsRef.current)) { event.preventDefault(); return true; }
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const t = docToText(ed.getJSON());
      lastEmitted.current = t;
      optsRef.current.onChange && optsRef.current.onChange(t);
    },
    onBlur: () => { optsRef.current.onBlur && optsRef.current.onBlur(); },
  });

  // Value replaced from outside (navigated to another page, unlinked via a chip…)
  useEffect(() => {
    if (!editor) return;
    const v = value || "";
    if (v !== lastEmitted.current) {
      lastEmitted.current = v;
      editor.commands.setContent(textToDoc(v), { emitUpdate: false });
    }
  }, [value, editor]);

  // Re-draw links when pages are created / renamed
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(wikiKey, true));
  }, [linkVersion, autoKey, editor]);

  useLayoutEffect(() => {
    if (editor && autoFocus) focusEditorNow(editor, "end");
  }, [editor]);  // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!apiRef) return;
    const run = (fn) => () => { if (editor && !editor.isDestroyed) fn(editor.chain().focus()).run(); };
    apiRef.current = {
      bold: run(c => c.toggleBold()),
      underline: run(c => c.toggleUnderline()),
      heading: run(c => c.toggleHeading({ level: 2 })),
      rule: run(c => c.setHorizontalRule()),
      bullets: run(c => c.toggleBulletList()),
      numbers: run(c => c.toggleOrderedList()),
      tasks: run(c => c.toggleTaskList()),
      hasSelection: () => !!editor && !editor.isDestroyed && !editor.state.selection.empty,
      wordSize: (delta) => stepWordSize(editor, delta),
      link: () => { if (!editor || editor.isDestroyed) return false; editor.view.focus(); return handleLinkKey(editor.view, optsRef.current); },
      focus: (where) => focusEditorNow(editor, where || "end"),
      selectedText: () => {
        if (!editor || editor.isDestroyed) return "";
        const { from, to } = editor.state.selection;
        return from === to ? "" : editor.state.doc.textBetween(from, to, "\n");
      },
    };
  }, [editor, apiRef]);

  return (
    <div className={className} style={style}
      onMouseDown={e => {
        // clicking the empty area below the text focuses the end of the note
        if (editor && e.target === e.currentTarget) { e.preventDefault(); focusEditorNow(editor, "end"); }
      }}>
      <style>{RICH_CSS}</style>
      <EditorContent editor={editor} style={{ minHeight: "100%", "--rt-size": editorSize + "px" }} />
    </div>
  );
}

// Formatting buttons shared by the note window and the floating panels
// Editor text size — a reading preference for this device, shared by every
// note window and panel (A− / A+ in the toolbar).
const EDITOR_SIZES = [13, 15, 17, 19, 22, 26];
const editorSizeListeners = new Set();
function readEditorSize() {
  try { const v = Number(localStorage.getItem("planner.editorSize")); if (EDITOR_SIZES.includes(v)) return v; } catch (e) { /* ignore */ }
  return 15;
}
function stepEditorSize(delta) {
  const cur = readEditorSize();
  const i = Math.max(0, Math.min(EDITOR_SIZES.length - 1, EDITOR_SIZES.indexOf(cur) + delta));
  try { localStorage.setItem("planner.editorSize", String(EDITOR_SIZES[i])); } catch (e) { /* ignore */ }
  editorSizeListeners.forEach(f => f(EDITOR_SIZES[i]));
}
function useEditorSize() {
  const [size, setSize] = useState(readEditorSize);
  useEffect(() => { editorSizeListeners.add(setSize); return () => editorSizeListeners.delete(setSize); }, []);
  return size;
}

function RichToolbar({ apiRef, compact, showLink }) {
  const size = useEditorSize();
  const base = compact
    ? { fontSize: 13, lineHeight: 1, padding: "3px 6px", border: "1px solid transparent", background: "transparent", color: "#666663", cursor: "pointer", borderRadius: 4, fontFamily: "inherit" }
    : { fontSize: 13, padding: "2px 8px", border: "1px solid #DDD7CC", background: "transparent", color: "#666663", cursor: "pointer", borderRadius: 4, fontFamily: "inherit", lineHeight: 1.3 };
  const btn = (label, action, title, extra = {}) => (
    <button key={title} onMouseDown={e => e.preventDefault()} onClick={() => apiRef.current && apiRef.current[action]()}
      title={title} style={{ ...base, ...extra }}
      onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; }}
      onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }}>{label}</button>
  );
  return (
    <>
      {btn("B", "bold", "Bold (⌘B)", { fontWeight: 700 })}
      {btn("U", "underline", "Underline (⌘U)", { textDecoration: "underline" })}
      {btn("H", "heading", "Heading", { fontWeight: 650 })}
      {btn("•", "bullets", "Bulleted list — or type “- ”", { fontSize: 15 })}
      {btn("1.", "numbers", "Numbered list — or type “1. ”")}
      {btn("☐", "tasks", "Checklist — or type “[ ] ”")}
      {btn("—", "rule", "Horizontal line — or type “---”")}
      {showLink && btn("Link", "link", "Link the selected words, or unlink the word under the cursor (⌘K)", { fontSize: 12 })}
      <span style={{ display: "inline-flex", marginLeft: compact ? 2 : 6, gap: compact ? 0 : 2 }}>
        <button data-size-down onMouseDown={e => e.preventDefault()}
          onClick={() => { const a = apiRef.current; if (a && a.hasSelection()) a.wordSize(-1); else stepEditorSize(-1); }}
          title={`Smaller — the selected words (⌘⇧,), or with nothing selected the whole page (now ${size}px)`}
          style={{ ...base, fontSize: 11 }}>A−</button>
        <button data-size-up onMouseDown={e => e.preventDefault()}
          onClick={() => { const a = apiRef.current; if (a && a.hasSelection()) a.wordSize(1); else stepEditorSize(1); }}
          title={`Bigger — the selected words (⌘⇧.), or with nothing selected the whole page (now ${size}px)`}
          style={{ ...base, fontSize: 15 }}>A+</button>
      </span>
    </>
  );
}

function NoteEntryForm({ entry, onSave, onCancel, onDelete, todoCategories, onAddTodo, onPopOut, titleLinked,
  linkExists, linkVersion, backlinks, onFollow, onOpenRef, onBack, backLabel,
  linkCtx, autoLinksFor, onCreateLink, onFollowAuto,
  tabs, onTabSelect, onTabClose, onTabNew }) {
  const [text, setText] = useState(entry?.text || "");
  const [title, setTitle] = useState(entry?.title || "");
  // Which ⌘K links are switched on / off for this page (saved with it)
  const [prefs, setPrefs] = useState(() => prefsOf(entry));
  const autoLinks = autoLinksFor ? autoLinksFor(prefs) : [];
  const createLink = (phrase) => {
    const link = onCreateLink && onCreateLink(phrase);
    if (!link) return;
    setPrefs(p => {
      const linkOff = (p.linkOff || []).filter(x => x !== link.id);
      let linkOn = p.linkOn || [];
      if (!linkApplies(link, { ...linkCtx, linkOn: [], linkOff: [] }) && !linkOn.includes(link.id)) linkOn = [...linkOn, link.id];
      return { linkOn, linkOff };
    });
  };
  const unlinkAuto = (id) => setPrefs(p => ({
    linkOn: (p.linkOn || []).filter(x => x !== id),
    linkOff: (p.linkOff || []).includes(id) ? p.linkOff : [...(p.linkOff || []), id],
  }));
  const [todoPicker, setTodoPicker] = useState(null);
  const [todoConfirm, setTodoConfirm] = useState(null);
  const apiRef = useRef(null);
  const handleCreateTodo = () => {
    const selected = (apiRef.current?.selectedText() || "").trim();
    const todoText = (selected || text.trim()).replace(/\*\*/g, "").replace(/__/g, "").replace(new RegExp(SIZE_RE_SRC, "g"), "$2");
    if (todoText) setTodoPicker({ text: todoText });
  };
  const handlePickCategory = (cat) => {
    if (todoPicker && onAddTodo) {
      onAddTodo(todoPicker.text, cat);
      setTodoPicker(null);
      setTodoConfirm(cat);
      setTimeout(() => setTodoConfirm(null), 2000);
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {tabs && (
        <div style={{ margin: "-6px 0 -2px" }}>
          <TabBar tabs={tabs} liveLabel={title.trim()}
            onSelect={i => onTabSelect(i, text, title, prefs)}
            onClose={i => onTabClose(i, text, title, prefs)}
            onNew={() => onTabNew(text, title, prefs)} />
        </div>
      )}
      {onBack && (
        <button onClick={() => onBack(text, title, prefs)} title="Back to the previous page" style={{
          alignSelf: "flex-start", fontSize: 12, padding: "2px 8px", marginBottom: -4,
          background: "transparent", color: "#185FA5", border: "none", cursor: "pointer",
        }}>← {backLabel || "Back"}</button>
      )}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px 12px", flexWrap: "wrap" }}>
        <input value={title} onChange={e => setTitle(e.target.value)}
          placeholder="Title (optional)" aria-label="Title"
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); apiRef.current?.focus("start"); } }}
          title={titleLinked ? "Other notes link to this page" : undefined}
          style={{ ...titleInputStyle, flexBasis: 220, color: titleLinked ? "#2E7D32" : titleInputStyle.color }} />
        <div style={{ display: "flex", gap: 4, alignItems: "center", flexShrink: 0, flexWrap: "wrap" }}>
          {onPopOut && (
            <button onClick={() => onPopOut(text, title, prefs)} title="Pop out into a floating panel you can keep open while using the rest of the planner" style={{
              fontSize: 12, padding: "2px 8px", border: "1px solid #DDD7CC", marginRight: 6,
              background: "transparent", color: "#666663", cursor: "pointer", borderRadius: 4,
              fontFamily: "inherit", lineHeight: 1.3,
            }}
              onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; }}
              onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }}
            >⧉ Pop out</button>
          )}
          <RichToolbar apiRef={apiRef} showLink={!!onFollow} />
        </div>
      </div>
      <RichEditor value={text} onChange={setText} autoFocus apiRef={apiRef}
        linkExists={linkExists} linkVersion={linkVersion}
        onLinkClick={onFollow ? (t, nw) => onFollow(t, nw, text, title, prefs) : undefined}
        autoLinks={autoLinks}
        onAutoLinkClick={onFollowAuto ? (id, nw) => onFollowAuto(id, nw, text, title, prefs) : undefined}
        onCreateLink={onCreateLink ? createLink : undefined}
        onUnlinkAuto={unlinkAuto}
        style={{
          padding: "12px 14px", minHeight: "min(52vh, 560px)", maxHeight: "70vh", overflowY: "auto",
          resize: "vertical", borderRadius: 8, border: "1px solid #DDD7CC", background: "#FFFDFA", cursor: "text",
        }} />
      {onFollow && (
        <LinkStrip text={text} exists={linkExists} backlinks={backlinks}
          onFollow={(t, nw) => onFollow(t, nw, text, title, prefs)}
          onUnlink={t => setText(unlinkAll(text, t))}
          onOpenRef={(ref, nw) => onOpenRef(ref, nw, text, title, prefs)}
          autoLinks={autoLinks}
          onFollowAuto={(id, nw) => onFollowAuto && onFollowAuto(id, nw, text, title, prefs)}
          onUnlinkAuto={unlinkAuto} />
      )}
      {todoPicker && (
        <div style={{ background: "#FFFDFA", borderRadius: 8, padding: "10px 12px" }}>
          <div style={{ fontSize: 12, color: "#666663", marginBottom: 6 }}>
            Add to-do: <span style={{ color: "#2B2B2B", fontWeight: 500 }}>"{todoPicker.text.length > 60 ? todoPicker.text.slice(0, 57) + "..." : todoPicker.text}"</span>
          </div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {todoCategories.map(cat => (
              <button key={cat.name} onClick={() => handlePickCategory(cat)} style={{
                fontSize: 12, padding: "4px 10px",
                background: cat.bg, color: cat.text, borderColor: cat.bg,
                borderRadius: 6, cursor: "pointer",
              }}
                onMouseEnter={e => e.currentTarget.style.opacity = "0.8"}
                onMouseLeave={e => e.currentTarget.style.opacity = "1"}
              >{cat.label}</button>
            ))}
            <button onClick={() => setTodoPicker(null)} style={{
              fontSize: 12, padding: "4px 8px", background: "transparent",
              color: "#999996", border: "none", cursor: "pointer",
            }}>✕</button>
          </div>
        </div>
      )}
      {todoConfirm && !todoPicker && (
        <div style={{ fontSize: 12, color: "#3B6D11", padding: "4px 0" }}>
          ✓ Added to {todoConfirm.label}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
        {entry && onDelete && <button onClick={onDelete} style={{ color: "#A32D2D", borderColor: "#F09595" }}>Delete</button>}
        {onAddTodo && !todoPicker && (
          <button onClick={handleCreateTodo} style={{
            fontSize: 12, padding: "4px 10px",
            background: "transparent", color: "#999996", borderColor: "#DDD7CC",
          }}
            onMouseEnter={e => { e.currentTarget.style.color = "#185FA5"; e.currentTarget.style.background = "#E6F1FB"; e.currentTarget.style.borderColor = "#85B7EB"; }}
            onMouseLeave={e => { e.currentTarget.style.color = "#999996"; e.currentTarget.style.background = "transparent"; e.currentTarget.style.borderColor = "#DDD7CC"; }}
          >→ To-do</button>
        )}
        <span style={{ flex: 1 }} />
        <button onClick={onCancel}>Cancel</button>
        <button onClick={() => { if (text.trim() || title.trim()) onSave(text.trim(), title.trim(), prefs); }} style={{ background: "#E6F1FB", color: "#185FA5", borderColor: "#85B7EB" }}>Save</button>
      </div>
    </div>
  );
}

// Tracks whether a mouse button / finger is currently down anywhere on the
// page. Panel saves wait for the press to finish: a save can change the height
// of the note card behind the panel, and if that reflow happens between
// mouse-down and mouse-up the browser drops the click.
let pointerIsDown = false;
let pointerUpWaiters = [];
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => { pointerIsDown = true; }, true);
  const release = () => {
    pointerIsDown = false;
    const waiters = pointerUpWaiters;
    pointerUpWaiters = [];
    // setTimeout lets the click event dispatch before the save re-renders
    waiters.forEach(fn => setTimeout(fn, 0));
  };
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
}
function afterPointerRelease(fn) {
  if (!pointerIsDown) { fn(); return; }
  if (!pointerUpWaiters.includes(fn)) pointerUpWaiters.push(fn);
}

// ─── FLOATING NOTE PANEL ─────────────────────────────────────────
// A non-modal, draggable, resizable note editor. Several can be open at once,
// and the rest of the planner stays fully usable behind them. Text autosaves
// shortly after you stop typing, and immediately when the panel loses focus.
// Roomy by default for writing, but never bigger than the window
function defaultPanelSize() {
  if (typeof window === "undefined") return { w: 620, h: 560 };
  return {
    w: Math.max(320, Math.min(620, window.innerWidth - 80)),
    h: Math.max(260, Math.min(560, window.innerHeight - 120)),
  };
}

function FloatingNotePanel({
  title, subtitle, accent, initialText, initialTitle, initialPrefs, initialPos, z,
  onSave, onClose, onDelete, onFocus, todoCategories, onAddTodo,
  docKey, linkExists, linkVersion, backlinks, onFollow, onOpenRef, onBack, backLabel,
  linkCtx, autoLinksFor, onCreateLink, onFollowAuto,
  tabs, onTabSelect, onTabClose, onTabNew, initialSize, initialMinimized, onLayout, titleLinked,
}) {
  const [text, setText] = useState(initialText || "");
  const [pageTitle, setPageTitle] = useState(initialTitle || "");
  const [prefs, setPrefs] = useState(() => initialPrefs || { linkOn: [], linkOff: [] });
  const [pos, setPos] = useState(initialPos);
  const [size, setSize] = useState(() => initialSize || defaultPanelSize());
  const [minimized, setMinimized] = useState(!!initialMinimized);
  const posRef = useRef(pos), sizeRef = useRef(size);
  const onLayoutRef = useRef(onLayout);
  onLayoutRef.current = onLayout;
  const [status, setStatus] = useState("");
  const [todoPicker, setTodoPicker] = useState(null);
  const [todoConfirm, setTodoConfirm] = useState(null);
  const apiRef = useRef(null);
  // Title + body compared together so either one changing triggers a save
  const snapshot = (tl, tx, pr) => tl.trim() + "\u0000" + tx.trim() + "\u0000" + JSON.stringify([(pr && pr.linkOn) || [], (pr && pr.linkOff) || []]);
  const valRef = useRef({ text, title: pageTitle, prefs });
  const lastSavedRef = useRef(snapshot(initialTitle || "", initialText || "", initialPrefs));
  const timerRef = useRef(null);
  // Saves always go to the page that's currently loaded — when the panel
  // switches page (tab, link, back), the old page is saved first.
  const onSaveRef = useRef(onSave);
  const loadedDocRef = useRef(docKey);
  if (loadedDocRef.current === docKey) onSaveRef.current = onSave;
  valRef.current = { text, title: pageTitle, prefs };

  const saveNow = useCallback(() => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    const { text: t, title: tl, prefs: pr } = valRef.current;
    const snap = snapshot(tl, t, pr);
    if (snap === lastSavedRef.current) { setStatus(s => (s === "saving" ? "saved" : s)); return; }
    if (!t.trim() && !tl.trim()) return; // never autosave an empty note over real content
    onSaveRef.current(t, tl, pr);
    lastSavedRef.current = snap;
    setStatus("saved");
  }, []);
  // Autosave/blur path: wait out any in-progress click first
  const flush = useCallback(() => afterPointerRelease(saveNow), [saveNow]);

  // The panel navigated to a different page (followed a link / went back):
  // load it. Refs are reset synchronously so a late autosave can't write the
  // old page's text into the new one.
  const firstDocRef = useRef(true);
  useLayoutEffect(() => {
    if (firstDocRef.current) { firstDocRef.current = false; return; }
    saveNow();                       // whatever was typed in the page we're leaving
    loadedDocRef.current = docKey;
    onSaveRef.current = onSave;
    const t = initialText || "", tl = initialTitle || "", pr = initialPrefs || { linkOn: [], linkOff: [] };
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    valRef.current = { text: t, title: tl, prefs: pr };
    lastSavedRef.current = snapshot(tl, t, pr);
    setText(t);
    setPageTitle(tl);
    setPrefs(pr);
    setStatus("");
    setTodoPicker(null);
    setTimeout(() => apiRef.current?.focus("start"), 0);
  }, [docKey]);  // eslint-disable-line react-hooks/exhaustive-deps

  // Leave this page: save it first, then let the parent navigate
  const leaveThen = (fn) => { saveNow(); fn(); };

  // Debounced autosave while typing
  useEffect(() => {
    if (snapshot(pageTitle, text, prefs) === lastSavedRef.current) return;
    setStatus("saving");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, 700);
  }, [text, pageTitle, prefs, flush]);

  const autoLinks = autoLinksFor ? autoLinksFor(prefs) : [];
  const createLink = (phrase) => {
    const link = onCreateLink && onCreateLink(phrase);
    if (!link) return;
    setPrefs(p => {
      const linkOff = (p.linkOff || []).filter(x => x !== link.id);
      let linkOn = p.linkOn || [];
      if (!linkApplies(link, { ...linkCtx, linkOn: [], linkOff: [] }) && !linkOn.includes(link.id)) linkOn = [...linkOn, link.id];
      return { linkOn, linkOff };
    });
  };
  const unlinkAuto = (id) => setPrefs(p => ({
    linkOn: (p.linkOn || []).filter(x => x !== id),
    linkOff: (p.linkOff || []).includes(id) ? p.linkOff : [...(p.linkOff || []), id],
  }));

  // Save on tab close / reload as a best effort
  useEffect(() => {
    const handler = () => saveNow();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [saveNow]);

  const handleClose = () => { saveNow(); onClose(); };

  // Drag by the header
  const startDrag = (e) => {
    if (e.target.closest("button")) return;
    e.preventDefault();
    onFocus();
    const startX = e.clientX, startY = e.clientY;
    const origin = { ...pos };
    const move = (ev) => {
      const nx = origin.x + (ev.clientX - startX);
      const ny = origin.y + (ev.clientY - startY);
      const np = {
        x: Math.min(Math.max(nx, 80 - size.w), window.innerWidth - 80),
        y: Math.min(Math.max(ny, 0), window.innerHeight - 40),
      };
      posRef.current = np;
      setPos(np);
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      onLayoutRef.current && onLayoutRef.current({ pos: posRef.current });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Resize from the bottom-right grip
  const startResize = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onFocus();
    const startX = e.clientX, startY = e.clientY;
    const origin = { ...size };
    const move = (ev) => {
      const ns = {
        w: Math.max(260, origin.w + (ev.clientX - startX)),
        h: Math.max(180, origin.h + (ev.clientY - startY)),
      };
      sizeRef.current = ns;
      setSize(ns);
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      onLayoutRef.current && onLayoutRef.current({ size: sizeRef.current });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const handleCreateTodo = () => {
    const selected = (apiRef.current?.selectedText() || "").trim();
    const todoText = (selected || text.trim()).replace(/\*\*/g, "").replace(/__/g, "").replace(new RegExp(SIZE_RE_SRC, "g"), "$2");
    if (todoText) setTodoPicker({ text: todoText });
  };

  const iconBtn = {
    fontSize: 13, lineHeight: 1, padding: "3px 7px", border: "1px solid transparent",
    background: "transparent", color: "#666663", cursor: "pointer", borderRadius: 4, fontFamily: "inherit",
  };

  return (
    <div
      onPointerDown={onFocus}
      style={{
        position: "fixed", left: pos.x, top: pos.y, zIndex: z,
        width: size.w, height: minimized ? "auto" : size.h,
        display: "flex", flexDirection: "column",
        background: "#FFFDFA", borderRadius: 10, overflow: "hidden",
        border: "1px solid #c9c7c0", borderTop: `3px solid ${accent.text}`,
        boxShadow: "0 10px 30px rgba(0,0,0,0.18), 0 2px 6px rgba(0,0,0,0.08)",
      }}
    >
      {/* Header — drag handle */}
      <div onPointerDown={startDrag} style={{
        display: "flex", alignItems: "center", gap: 6, padding: "6px 6px 6px 12px",
        background: accent.bg, cursor: "move", userSelect: "none", flexShrink: 0,
      }}>
        <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: accent.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {minimized ? (pageTitle.trim() || entryLabel({ text }) || title) : title}
          </div>
          <div style={{ fontSize: 12, color: "#999996", whiteSpace: "nowrap" }}>
            {minimized ? title : subtitle}
            {status === "saving" && <span style={{ marginLeft: 6 }}>· saving…</span>}
            {status === "saved" && <span style={{ marginLeft: 6, color: "#3B6D11" }}>· saved</span>}
          </div>
        </div>
        {!minimized && (
          <>
            <RichToolbar apiRef={apiRef} compact showLink={!!onFollow} />
          </>
        )}
        <button onClick={() => { saveNow(); onLayoutRef.current && onLayoutRef.current({ minimized: !minimized }); setMinimized(m => !m); }} title={minimized ? "Expand" : "Minimize"} style={iconBtn}>{minimized ? "▢" : "–"}</button>
        <button onClick={handleClose} title="Close (saves first)" style={{ ...iconBtn, fontSize: 16 }}>×</button>
      </div>

      {!minimized && (
        <>
          {tabs && (
            <div style={{ padding: "6px 8px 0", background: "#fbfbfa", flexShrink: 0 }}>
              <TabBar tabs={tabs} liveLabel={pageTitle.trim()}
                onSelect={i => leaveThen(() => onTabSelect(i))}
                onClose={i => (tabs[i] && tabs[i].active ? leaveThen(() => onTabClose(i)) : onTabClose(i))}
                onNew={() => leaveThen(onTabNew)} />
            </div>
          )}
          {onBack && (
            <div style={{ padding: "6px 10px 0", flexShrink: 0 }}>
              <button onClick={() => leaveThen(onBack)} title="Back to the previous page" style={{
                fontSize: 12, padding: "1px 4px", background: "transparent", color: "#185FA5", border: "none", cursor: "pointer",
              }}>← {backLabel || "Back"}</button>
            </div>
          )}
          <div style={{ padding: "8px 14px 0", flexShrink: 0, display: "flex" }}>
            <input value={pageTitle} onChange={e => setPageTitle(e.target.value)} onBlur={flush}
              placeholder="Title (optional)" aria-label="Title"
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); apiRef.current?.focus("start"); } }}
              title={titleLinked ? "Other notes link to this page" : undefined}
              style={{ ...titleInputStyle, fontSize: 16, color: titleLinked ? "#2E7D32" : titleInputStyle.color }} />
          </div>
          <RichEditor value={text} onChange={setText} onBlur={flush} autoFocus apiRef={apiRef}
            linkExists={linkExists} linkVersion={linkVersion}
            onLinkClick={onFollow ? (t, nw) => leaveThen(() => onFollow(t, nw)) : undefined}
            autoLinks={autoLinks}
            onAutoLinkClick={onFollowAuto ? (id, nw) => leaveThen(() => onFollowAuto(id, nw)) : undefined}
            onCreateLink={onCreateLink ? createLink : undefined}
            onUnlinkAuto={unlinkAuto}
            style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "10px 14px", cursor: "text" }} />
          {(extractLinks(text).length > 0 || findAutoLinks(text, autoLinks).length > 0 || (backlinks && backlinks.length > 0)) && (
            <div style={{ padding: "8px 12px", borderTop: "1px solid #eeede9", flexShrink: 0, maxHeight: 110, overflowY: "auto" }}>
              <LinkStrip text={text} exists={linkExists} backlinks={backlinks}
                onFollow={(t, nw) => leaveThen(() => onFollow(t, nw))}
                onUnlink={t => setText(unlinkAll(text, t))}
                onOpenRef={(ref, nw) => leaveThen(() => onOpenRef(ref, nw))}
                autoLinks={autoLinks}
                onFollowAuto={(id, nw) => onFollowAuto && leaveThen(() => onFollowAuto(id, nw))}
                onUnlinkAuto={unlinkAuto} />
            </div>
          )}
          {todoPicker && (
            <div style={{ background: "#FFFDFA", padding: "8px 10px", borderTop: "1px solid #eeede9", flexShrink: 0 }}>
              <div style={{ fontSize: 12, color: "#666663", marginBottom: 5 }}>
                Add to-do: <span style={{ color: "#2B2B2B", fontWeight: 500 }}>"{todoPicker.text.length > 50 ? todoPicker.text.slice(0, 47) + "..." : todoPicker.text}"</span>
              </div>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                {todoCategories.map(cat => (
                  <button key={cat.name} onClick={() => {
                    onAddTodo(todoPicker.text, cat);
                    setTodoPicker(null);
                    setTodoConfirm(cat.label);
                    setTimeout(() => setTodoConfirm(null), 2000);
                  }} style={{ fontSize: 12, padding: "3px 8px", background: cat.bg, color: cat.text, borderColor: cat.bg, borderRadius: 6 }}>{cat.label}</button>
                ))}
                <button onClick={() => setTodoPicker(null)} style={{ fontSize: 12, padding: "3px 6px", border: "none", color: "#999996" }}>✕</button>
              </div>
            </div>
          )}
          <div style={{
            display: "flex", alignItems: "center", gap: 6, padding: "5px 8px",
            borderTop: "1px solid #eeede9", background: "#fbfbfa", flexShrink: 0, position: "relative",
          }}>
            {onDelete && (
              <button onClick={onDelete} style={{ fontSize: 12, padding: "2px 8px", color: "#A32D2D", borderColor: "#F09595" }}>Delete</button>
            )}
            {!todoPicker && (
              <button onClick={handleCreateTodo} style={{ fontSize: 12, padding: "2px 8px", color: "#666663" }}>→ To-do</button>
            )}
            {todoConfirm && <span style={{ fontSize: 12, color: "#3B6D11" }}>✓ Added to {todoConfirm}</span>}
            <span style={{ flex: 1 }} />
            <div onPointerDown={startResize} title="Drag to resize" style={{
              width: 14, height: 14, cursor: "nwse-resize", marginRight: -2,
              background: "linear-gradient(135deg, transparent 50%, #c9c7c0 50%, #c9c7c0 58%, transparent 58%, transparent 70%, #c9c7c0 70%, #c9c7c0 78%, transparent 78%)",
            }} />
          </div>
        </>
      )}
    </div>
  );
}

// ─── EDITOR TABS ─────────────────────────────────────────────────
function TabBar({ tabs, onSelect, onClose, onNew, liveLabel }) {
  return (
    <div data-tabbar style={{ display: "flex", alignItems: "flex-end", gap: 2, overflowX: "auto", borderBottom: "1px solid #e4e3df", flexShrink: 0, scrollbarWidth: "thin" }}>
      {tabs.map((t, i) => {
        const label = (t.active && liveLabel) || t.label;
        return (
          <div key={t.key} data-tab={label} data-active={t.active ? "1" : "0"}
            onMouseDown={e => { if (!t.active) e.preventDefault(); }}
            onClick={() => { if (!t.active) onSelect(i); }}
            title={label}
            style={{
              display: "flex", alignItems: "center", gap: 2, maxWidth: 190, minWidth: 0, flexShrink: 0,
              padding: "4px 4px 4px 10px", fontSize: 12, marginBottom: -1,
              cursor: t.active ? "default" : "pointer",
              background: t.active ? "#ffffff" : "transparent",
              border: "1px solid " + (t.active ? "#e4e3df" : "transparent"),
              borderBottomColor: t.active ? "#ffffff" : "transparent",
              borderRadius: "6px 6px 0 0",
              color: t.active ? "#2B2B2B" : "#777774", fontWeight: t.active ? 600 : 400,
            }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
            <button onMouseDown={e => e.preventDefault()} onClick={e => { e.stopPropagation(); onClose(i); }} title="Close tab" aria-label="Close tab"
              style={{ border: "none", background: "transparent", padding: "0 4px", fontSize: 14, lineHeight: 1, color: "#999996", borderRadius: 3 }}>×</button>
          </div>
        );
      })}
      <button onMouseDown={e => e.preventDefault()} onClick={onNew} title="New page in this category (⌘-click a link also opens a tab)" aria-label="New tab"
        style={{ border: "none", background: "transparent", fontSize: 17, lineHeight: 1, padding: "3px 9px 5px", color: "#666663", flexShrink: 0 }}>+</button>
    </div>
  );
}

// Display order of a category's cards. Cards you've dragged keep their spot;
// new notes go on top (newest first), new Library pages go at the bottom.
function orderEntries(kind, list) {
  const placed = list.filter(e => typeof e.pos === "number").sort((a, b) => a.pos - b.pos);
  const loose = list.filter(e => typeof e.pos !== "number");
  if (kind === "note") {
    loose.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return [...loose, ...placed];
  }
  return [...placed, ...loose];
}

// ─── KEYBOARD SHORTCUTS ──────────────────────────────────────────
// Calendar views, in the order D steps through them
// Today's card: white paper with a warm edge, so coloured event names stay readable
const TODAY_BG = "#FFF5E6";        // light honey — stands off the cream page
const TODAY_BORDER = "#DDAE6A";
const TODAY_TASKS_BG = "#F8E6C9";  // deeper honey band for the day's to-dos
const TODAY_TASKS_LINE = "#E6C189";
const TODAY_ACCENT = "#B0601C";

// Outline of the small tool buttons (Hide, Search, Categories…)
const TOOL_BORDER = "#BDB3A3";

const CAL_VIEWS = [
  { key: "day", label: "Day" },
  { key: "workweek", label: "Mon–Fri" },
  { key: "week", label: "Week" },
];
const NEXT_VIEW = { week: "workweek", workweek: "day", day: "week" };

const SHORTCUTS = [
  ["1 / 2 / 3", "To-Do / Notes / Library"],
  ["D", "Cycle the calendar: Week → Mon–Fri → Day"],
  ["← / →", "Previous / next week (day, in Day view)"],
  ["T", "New to-do — pick a category"],
  ["N", "New note — pick a category"],
  ["P", "New Library page — pick a category"],
  ["C", "New calendar event — pick a day (today is preselected)"],
  ["X", "Collapse / expand every category in this tab"],
  ["H", "Hide / show the calendar"],
  ["⌘K or /", "Search"],
  ["?", "Show this list"],
];

// Small "which category?" chooser: type to filter, ↑↓ + Enter, or press 1–9
function QuickPicker({ title, options, onPick, onClose, initialSel = 0 }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(initialSel);
  const backdropRef = useRef(null);
  const list = options.filter(o => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  const firstRender = useRef(true);
  useEffect(() => { if (firstRender.current) { firstRender.current = false; return; } setSel(0); }, [q]);
  const onKeyDown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel(i => Math.min(i + 1, list.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel(i => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (list[sel]) onPick(list[sel]); }
    else if (!q && /^[1-9]$/.test(e.key) && list[Number(e.key) - 1]) { e.preventDefault(); onPick(list[Number(e.key) - 1]); }
  };
  return (
    <div ref={backdropRef} data-quick-picker
      onMouseDown={e => { if (e.target === backdropRef.current) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 5000, background: "rgba(40,30,15,0.28)", display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "14vh 1rem 1rem" }}>
      <div style={{ width: "100%", maxWidth: 380, background: "#FFFDFA", borderRadius: 12, border: "1px solid #DDD7CC", boxShadow: "0 18px 50px rgba(0,0,0,0.22)", overflow: "hidden" }}>
        <div style={{ padding: "12px 14px 8px", fontSize: 16, fontWeight: 600, color: "#2B2B2B" }}>{title}</div>
        <div style={{ padding: "0 14px 8px" }}>
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKeyDown}
            placeholder="Type to filter, or press a number" aria-label="Filter categories" style={{ fontSize: 15 }} />
        </div>
        <div style={{ maxHeight: "50vh", overflowY: "auto", paddingBottom: 6 }}>
          {list.length === 0 && <div style={{ padding: "8px 16px", fontSize: 13, color: "#999996" }}>No matching category</div>}
          {list.map((o, i) => (
            <div key={o.key} data-pick={o.label} onMouseEnter={() => setSel(i)} onClick={() => onPick(o)}
              style={{
                display: "flex", alignItems: "center", gap: 10, padding: "7px 16px", cursor: "pointer",
                background: i === sel ? "#EEF4FB" : "transparent", paddingLeft: 16 + (o.indent || 0) * 14,
              }}>
              <span style={{ width: 16, fontSize: 12, color: "#999996", textAlign: "right", flexShrink: 0 }}>{!q && i < 9 ? i + 1 : ""}</span>
              {o.color && <span style={{ width: 8, height: 8, borderRadius: 4, background: o.color, flexShrink: 0 }} />}
              <span style={{ fontSize: 15, color: "#2B2B2B", fontWeight: o.strong ? 600 : 400 }}>{o.label}</span>
              {o.note && <span style={{ fontSize: 12, color: "#999996", marginLeft: "auto" }}>{o.note}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ShortcutsHelp({ onClose }) {
  const backdropRef = useRef(null);
  return (
    <div ref={backdropRef} data-shortcuts-help onMouseDown={e => { if (e.target === backdropRef.current) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 5000, background: "rgba(40,30,15,0.28)", display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "14vh 1rem 1rem" }}>
      <div style={{ width: "100%", maxWidth: 420, background: "#FFFDFA", borderRadius: 12, border: "1px solid #DDD7CC", boxShadow: "0 18px 50px rgba(0,0,0,0.22)", padding: "14px 18px 16px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <span style={{ fontSize: 16, fontWeight: 600, color: "#2B2B2B" }}>Keyboard shortcuts</span>
          <button onClick={onClose} style={{ border: "none", fontSize: 16, padding: "0 6px", color: "#999996" }} aria-label="Close">×</button>
        </div>
        {SHORTCUTS.map(([k, what]) => (
          <div key={k} style={{ display: "flex", gap: 14, padding: "5px 0", fontSize: 15, color: "#2B2B2B" }}>
            <span style={{ width: 92, flexShrink: 0 }}>
              <kbd style={{ fontFamily: "inherit", fontSize: 13, padding: "1px 7px", border: "1px solid #DDD7CC", borderBottomWidth: 2, borderRadius: 5, background: "#FAF8F5" }}>{k}</kbd>
            </span>
            <span>{what}</span>
          </div>
        ))}
        <div style={{ fontSize: 12, color: "#999996", marginTop: 10 }}>Shortcuts work whenever you're not typing in a field.</div>
      </div>
    </div>
  );
}

// ─── LINKS TAB ───────────────────────────────────────────────────
function LinksManager({ links, findPage, usage, onRename, onScope, onRemove, onOpenPage, onCreatePage, onOpenRef, getCatColor }) {
  const [openId, setOpenId] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const sorted = [...links].sort((a, b) => a.term.localeCompare(b.term, undefined, { sensitivity: "base" }));
  const meta = (e) => e.metaKey || e.ctrlKey;
  return (
    <div>
      <div style={{ fontSize: 12, color: "#999996", marginBottom: 14, lineHeight: 1.6 }}>
        Select words in a note and press <b>⌘K</b> to make a link. From then on those words link by themselves —
        on pages in the same Library category, or everywhere if you set it to <i>Everywhere</i>.
        Press ⌘K on a linked word (or × on its chip) to stop it linking on one page.
      </div>
      {sorted.length === 0 && (
        <div style={{ fontSize: 13, color: "#999996", padding: "20px 0" }}>No links yet.</div>
      )}
      {sorted.map(link => {
        const page = findPage(link.pageId);
        const used = usage(link);
        const cc = link.category ? getCatColor(link.category) : null;
        return (
          <div key={link.id} data-link-row={link.term} style={{ borderBottom: "0.5px solid #e4e3df", padding: "10px 0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <input key={link.term} defaultValue={link.term} aria-label="Linked words"
                onBlur={e => { if (e.target.value.trim() !== link.term && !onRename(link.id, e.target.value)) e.target.value = link.term; }}
                onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = link.term; e.currentTarget.blur(); } }}
                style={{ width: 200, fontSize: 14, fontWeight: 600, padding: "4px 8px", border: "1px solid transparent", background: "transparent" }}
                onFocus={e => { e.currentTarget.style.borderColor = "#DDD7CC"; e.currentTarget.style.background = "#fff"; }}
                onBlurCapture={e => { e.currentTarget.style.borderColor = "transparent"; e.currentTarget.style.background = "transparent"; }} />
              <span style={{ color: "#999996", fontSize: 12 }}>→</span>
              {page ? (
                <button onClick={e => onOpenPage(page, meta(e))} title="Open the page · ⌘-click: separate window" style={{
                  fontSize: 13, padding: "3px 10px", background: cc ? cc.bg : "#f2f1ee", color: cc ? cc.text : "#444441", borderColor: "transparent", borderRadius: 12,
                }}>{entryLabel(page.entry)}{page.category ? <span style={{ opacity: 0.7 }}> · {page.category}</span> : null}</button>
              ) : (
                <button onClick={() => onCreatePage(link.id)} title="Create the page now" style={{
                  fontSize: 12, padding: "3px 10px", color: "#666663", border: "1px dashed #b4b2a9", borderRadius: 12, background: "transparent",
                }}>+ create page{link.category ? ` in ${link.category}` : ""}</button>
              )}
              <span style={{ flex: 1 }} />
              <select value={link.scope} onChange={e => onScope(link.id, e.target.value)} aria-label="Where this link works" style={{ fontSize: 12 }}>
                <option value="category">{link.category ? `Only in ${link.category}` : "Only where I linked it"}</option>
                <option value="universal">Everywhere</option>
              </select>
              <button onClick={() => setOpenId(openId === link.id ? null : link.id)} style={{ fontSize: 12, padding: "3px 8px", color: "#666663" }}>
                Used on {used.length} page{used.length === 1 ? "" : "s"} {openId === link.id ? "▴" : "▾"}
              </button>
              {confirmId === link.id ? (
                <>
                  <button onClick={() => { onRemove(link.id); setConfirmId(null); }} style={{ fontSize: 12, padding: "3px 8px", color: "#A32D2D", borderColor: "#F09595" }}>Remove link</button>
                  <button onClick={() => setConfirmId(null)} style={{ fontSize: 12, padding: "3px 8px" }}>Keep</button>
                </>
              ) : (
                <button onClick={() => setConfirmId(link.id)} title="Stop linking these words everywhere (your text and the page stay)" style={{ fontSize: 12, padding: "3px 8px", color: "#999996" }}>Remove</button>
              )}
            </div>
            {openId === link.id && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "8px 0 2px 8px" }}>
                {used.length === 0 && <span style={{ fontSize: 12, color: "#999996" }}>Not used on any page right now.</span>}
                {used.map(r => (
                  <button key={r.kind + r.entry.id} onClick={e => onOpenRef(r, meta(e))} style={{ fontSize: 12, padding: "2px 9px", borderRadius: 12, background: "#FFFDFA" }}>
                    {entryLabel(r.entry)} <span style={{ color: "#999996" }}>· {r.kind === "note" ? `${r.category} (notes)` : r.category}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── SEARCH ──────────────────────────────────────────────────────
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
// Plain searchable text: drop **bold** / __underline__ markers, flatten newlines
function plainText(str) {
  return stripSizes(str).replace(/\*\*|__|\[\[|\]\]/g, "").replace(/\s*\n\s*/g, " ").trim();
}
function searchTerms(query) {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}
// Every term must appear somewhere (any order), so "supervision Kim" finds
// "Kim mentioned supervision" as well as an exact phrase.
function matchesAll(text, terms) {
  const lower = text.toLowerCase();
  return terms.every(t => lower.includes(t));
}
// A short window around the first match, for long notes
function makeSnippet(text, terms, radius = 60, length = 170) {
  const lower = text.toLowerCase();
  let first = -1;
  terms.forEach(t => {
    const i = lower.indexOf(t);
    if (i !== -1 && (first === -1 || i < first)) first = i;
  });
  if (text.length <= length || first === -1) return text.length <= length ? text : text.slice(0, length) + "…";
  let start = Math.max(0, first - radius);
  if (start > 0) {
    const space = text.indexOf(" ", start);
    if (space !== -1 && space < first) start = space + 1;
  }
  const end = Math.min(text.length, start + length);
  return (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
}
function Highlighted({ text, terms }) {
  if (!terms.length) return text;
  const parts = text.split(new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi"));
  // With one capture group, the matched pieces land on the odd indices
  return parts.map((p, i) => (i % 2 === 1
    ? <mark key={i} style={{ background: "#FFE58F", color: "inherit", borderRadius: 2, padding: "0 1px" }}>{p}</mark>
    : <span key={i}>{p}</span>));
}

function SearchModal({ data, flatCategories, noteCategories, libraryCategories, initialQuery, onQueryChange, onSelect, onClose }) {
  const [query, setQuery] = useState(initialQuery || "");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const backdropRef = useRef(null);
  useEffect(() => { inputRef.current?.focus(); inputRef.current?.select(); }, []);

  const terms = searchTerms(query);
  const ready = query.trim().length >= 2;

  const groups = (() => {
    if (!ready) return [];
    const out = [];

    // To-dos: priority levels, then categories in their display order
    const todos = [];
    PRIORITIES.forEach(p => (data.todos.priority[p] || []).forEach(item => {
      const t = plainText(item.text);
      if (matchesAll(t, terms)) todos.push({ kind: "todo", id: item.id, text: t, section: "priority", key: p, meta: `${p} priority` });
    }));
    flatCategories.forEach(c => (data.todos.flat[c] || []).forEach(item => {
      const t = plainText(item.text);
      if (matchesAll(t, terms)) todos.push({ kind: "todo", id: item.id, text: t, section: "flat", key: c, meta: item.later ? `${c} · Later` : c, later: !!item.later });
    }));
    if (todos.length) out.push({ label: "To-Do", items: todos });

    // Notes: newest week first, newest entry first within a week
    const notes = [];
    Object.keys(data.notes || {}).sort().reverse().forEach(week => {
      const [, m, d] = week.split("-");
      const weekLabel = `week of ${Number(m)}/${Number(d)}`;
      const inWeek = [];
      noteCategories.forEach(c => ((data.notes[week] || {})[c] || []).forEach(entry => {
        const t = plainText((entry.title ? entry.title + " — " : "") + entry.text);
        if (matchesAll(t, terms)) inWeek.push({ kind: "note", id: entry.id, text: t, key: c, week, meta: `${c} · ${weekLabel}`, at: entry.updatedAt || 0 });
      }));
      inWeek.sort((a, b) => b.at - a.at);
      notes.push(...inWeek);
    });
    if (notes.length) out.push({ label: "Notes", items: notes });

    const lib = [];
    libraryCategories.forEach(c => ((data.library || {})[c] || []).forEach(entry => {
      const t = plainText((entry.title ? entry.title + " — " : "") + entry.text);
      if (matchesAll(t, terms)) lib.push({ kind: "library", id: entry.id, text: t, key: c, meta: c });
    }));
    if (lib.length) out.push({ label: "Library", items: lib });

    const done = [];
    (data.completed || []).slice().reverse().forEach(item => {
      const t = plainText(item.text);
      if (matchesAll(t, terms)) done.push({ kind: "completed", id: item.id, text: t, meta: `done ${formatCompletedDate(item.completedAt)}${item.fromKey ? ` · from ${item.fromKey}` : ""}` });
    });
    if (done.length) out.push({ label: "Completed", items: done });

    return out;
  })();

  const CAP = 40;
  const flat = [];
  groups.forEach(g => g.items.slice(0, CAP).forEach(r => flat.push(r)));
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  useEffect(() => { setSelected(0); }, [query]);
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-result-idx="${selected}"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const choose = (r) => { if (r) onSelect(r); };
  const onKeyDown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setSelected(i => Math.min(i + 1, flat.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSelected(i => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); choose(flat[selected]); }
  };

  const kindIcon = { todo: "☐", note: "✎", library: "❏", completed: "✓" };
  let runningIdx = 0;

  return (
    <div ref={backdropRef}
      onMouseDown={e => { if (e.target === backdropRef.current) onClose(); }}
      style={{
        position: "fixed", inset: 0, zIndex: 5000, background: "rgba(0,0,0,0.35)",
        display: "flex", justifyContent: "center", alignItems: "flex-start",
        padding: "10vh 1rem 1rem",
      }}>
      <div style={{
        width: "100%", maxWidth: 640, maxHeight: "75vh",
        display: "flex", flexDirection: "column",
        background: "#FFFDFA", borderRadius: 12, overflow: "hidden",
        border: "1px solid #c9c7c0", boxShadow: "0 18px 50px rgba(0,0,0,0.25)",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderBottom: "1px solid #eeede9" }}>
          <span style={{ fontSize: 16, color: "#999996" }}>⌕</span>
          <input ref={inputRef} value={query}
            onChange={e => { setQuery(e.target.value); onQueryChange(e.target.value); }}
            onKeyDown={onKeyDown}
            placeholder="Search to-dos, notes, library…"
            style={{ flex: 1, border: "none", outline: "none", fontSize: 16, padding: "6px 0" }} />
          {ready && <span style={{ fontSize: 12, color: "#999996", whiteSpace: "nowrap" }}>{total} result{total === 1 ? "" : "s"}</span>}
          <button onClick={onClose} title="Close (Esc)" style={{ fontSize: 16, lineHeight: 1, padding: "2px 7px", border: "none", color: "#999996" }}>×</button>
        </div>

        <div ref={listRef} style={{ overflowY: "auto", padding: "4px 0 8px" }}>
          {!ready && (
            <div style={{ padding: "16px 18px", fontSize: 12, color: "#999996", lineHeight: 1.6 }}>
              Type at least 2 characters. Multiple words match in any order.<br />
              ↑ ↓ to move · Enter to open · Esc to close · ⌘K or / to search from anywhere
            </div>
          )}
          {ready && total === 0 && (
            <div style={{ padding: "16px 18px", fontSize: 13, color: "#999996" }}>No matches for “{query.trim()}”</div>
          )}
          {groups.map(g => (
            <div key={g.label}>
              <div style={{
                fontSize: 12, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase",
                color: "#999996", padding: "10px 18px 4px",
              }}>{g.label} · {g.items.length}</div>
              {g.items.slice(0, CAP).map(r => {
                const idx = runningIdx++;
                const active = idx === selected;
                return (
                  <div key={r.kind + r.id} data-result-idx={idx}
                    onMouseEnter={() => setSelected(idx)}
                    onClick={() => choose(r)}
                    style={{
                      display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer",
                      padding: "7px 18px", background: active ? "#E6F1FB" : "transparent",
                      borderLeft: active ? "3px solid #185FA5" : "3px solid transparent",
                    }}>
                    <span style={{ fontSize: 12, color: "#999996", width: 12, flexShrink: 0, marginTop: 1 }}>{kindIcon[r.kind]}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{
                        fontSize: 13, lineHeight: 1.45,
                        color: r.kind === "completed" ? "#999996" : "#2B2B2B",
                        textDecoration: r.kind === "completed" ? "line-through" : "none",
                      }}>
                        <Highlighted text={makeSnippet(r.text, terms)} terms={terms} />
                      </div>
                      <div style={{ fontSize: 12, color: "#999996", marginTop: 1 }}>{r.meta}</div>
                    </div>
                  </div>
                );
              })}
              {g.items.length > CAP && (
                <div style={{ fontSize: 12, color: "#999996", padding: "4px 18px 4px 40px", fontStyle: "italic" }}>
                  +{g.items.length - CAP} more — add a word to narrow it down
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const PANELS_KEY = "planner.openPanels.v1";

// ─── MAIN PLANNER ────────────────────────────────────────────────

export default function Planner() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [dragItem, setDragItem] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const dragItemRef = useRef(null);
  const dropTargetRef = useRef(null);
  // Separate drag state for reordering planned to-dos inside a calendar day,
  // kept distinct from the to-do list drag so the two can't interfere.
  const [planDrag, setPlanDrag] = useState(null);
  const [planDropIdx, setPlanDropIdx] = useState(null);
  const planDragRef = useRef(null);
  const [planDropCell, setPlanDropCell] = useState(null);   // "monday|day" being hovered
  const planDropRef = useRef(null);
  const [weekOffset, setWeekOffset] = useState(0);
  // Open floating note panels: { pid, kind: "note"|"library", category, weekKey, entryId, isNew, initialText, initialPos, z }
  const [floatingNotes, setFloatingNotes] = useState([]);
  const restoredPanelsRef = useRef(false);
  const [quickPick, setQuickPick] = useState(null);     // { kind: "todo" | "note" | "library" }
  const [showKeys, setShowKeys] = useState(false);
  const shortcutRef = useRef(null);                      // set each render with the current state
  // Dragging a category heading to reorder categories (To-Do, Notes, Library)
  const catDragRef = useRef(null);
  const catDropRef = useRef(null);
  const [catDrop, setCatDrop] = useState(null);
  const [catDrag, setCatDrag] = useState(null);   // the category being moved (dimmed)
  // Dragging note / page cards to reorder them
  const cardDragRef = useRef(null);
  const cardDropRef = useRef(null);
  const [cardDrag, setCardDrag] = useState(null);
  const [cardDrop, setCardDrop] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  // { id, n } — `n` changes on every jump so re-selecting the same result still scrolls/flashes
  const [highlight, setHighlight] = useState(null);
  const zCounterRef = useRef(900);
  // Always holds the newest planner data, so delayed saves (panel autosave
  // timers) never write back a stale snapshot over newer changes.
  const dataRef = useRef(null);
  const [isMobile, setIsMobile] = useState(false);
  const [mobileDayIndex, setMobileDayIndex] = useState(() => {
    const today = new Date().getDay();
    return today === 0 ? 6 : today - 1;
  });
  const [desktopDayIndex, setDesktopDayIndex] = useState(() => {
    const today = new Date().getDay();
    return today === 0 ? 6 : today - 1;
  });

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  useEffect(() => {
    loadData().then(loaded => {
      setData(loaded || sampleData());
      setLoading(false);
    });
  }, []);

  // Jump to a different week from the *week* controls. This resets the focused
  // day (to today, or Monday for other weeks). Day-level stepping must NOT go
  // through here — it sets the week and day together and would otherwise have
  // its day clobbered back to Monday when crossing a week boundary.
  const goToWeek = (offset) => {
    setWeekOffset(offset);
    const todayIdx = (() => { const d = new Date().getDay(); return d === 0 ? 6 : d - 1; })();
    const dayIdx = offset === 0 ? todayIdx : 0;
    setMobileDayIndex(dayIdx);
    setDesktopDayIndex(dayIdx);
  };

  // Step one day forward/back, rolling into the adjacent week at the edges.
  const stepDay = (currentIdx, delta, setter) => {
    const rawIdx = currentIdx + delta;
    if (rawIdx < 0) { setWeekOffset(weekOffset - 1); setter(6); }
    else if (rawIdx > 6) { setWeekOffset(weekOffset + 1); setter(0); }
    else setter(rawIdx);
  };

  const persist = useCallback((newData) => {
    dataRef.current = newData;
    setData(newData);
    saveData(newData);
  }, []);
  // Every write goes through persist, so the rendered `data` is always the newest.
  dataRef.current = data;

  // Apply a change to the *latest* data rather than this render's snapshot.
  // Returning null from the updater means "nothing to save".
  const persistUpdate = (updater) => {
    const base = dataRef.current;
    if (!base) return;
    const next = updater(base);
    if (next) persist(next);
  };

  const weekDates = getWeekDates(weekOffset);
  const viewingMonday = getMondayStr(weekOffset);

  // Single-key shortcuts (see SHORTCUTS); the handler is rebuilt every render
  useEffect(() => {
    const onKey = (e) => { if (shortcutRef.current) shortcutRef.current(e); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ⌘K / Ctrl+K anywhere, or "/" when not typing, opens search
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented) return;   // an editor used ⌘K to link/unlink
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const t = e.target;
        const tag = t && t.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // After jumping to a search result: scroll it into view, flash it, then fade
  useEffect(() => {
    if (!highlight) return;
    const el = document.querySelector(`[data-entry-id="${highlight.id}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    const t = setTimeout(() => setHighlight(null), 2600);
    return () => clearTimeout(t);
  }, [highlight]);
  const isHighlighted = (id) => highlight && highlight.id === id;

  // Open panels (and their tabs, position and size) are remembered in this
  // browser and come back after a reload.
  useEffect(() => {
    if (loading || !restoredPanelsRef.current) return;
    try {
      localStorage.setItem(PANELS_KEY, JSON.stringify(floatingNotes.map(p => ({
        pid: p.pid, tabs: p.tabs, activeIdx: p.activeIdx,
        pos: p.pos || p.initialPos, size: p.size || p.initialSize || null, minimized: !!p.minimized,
      }))));
    } catch (e) { /* storage unavailable — panels just won't be remembered */ }
  }, [floatingNotes, loading]);
  useEffect(() => {
    if (loading || restoredPanelsRef.current) return;
    restoredPanelsRef.current = true;
    if (window.innerWidth < 768) return;
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(PANELS_KEY) || "[]"); } catch (e) { saved = []; }
    const panels = [];
    (Array.isArray(saved) ? saved : []).forEach(sp => {
      const tabs = (sp.tabs || []).filter(t => t && lookupEntry(t));
      if (!tabs.length) return;
      zCounterRef.current += 1;
      const pos = sp.pos ? {
        x: Math.min(Math.max(sp.pos.x, 0), Math.max(0, window.innerWidth - 160)),
        y: Math.min(Math.max(sp.pos.y, 0), Math.max(0, window.innerHeight - 60)),
      } : { x: 40, y: 70 };
      panels.push(panelWithActive({
        pid: sp.pid || uid(), z: zCounterRef.current,
        initialPos: pos, pos, initialSize: sp.size || null, size: sp.size || null,
        initialMinimized: !!sp.minimized, minimized: !!sp.minimized,
      }, tabs, Math.min(sp.activeIdx || 0, tabs.length - 1)));
    });
    if (panels.length) setFloatingNotes(panels);
  }, [loading]);  // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div style={{ padding: "2rem", color: "#666663" }}>Loading...</div>;
  if (!data) return null;

  const flatCategories = data.flatCategories || Object.keys(data.todos.flat);
  const noteCategories = data.noteCategories || DEFAULT_NOTE_CATEGORIES;
  const activeTab = data.activeTab || "todo";

  const setActiveTab = (tab) => persist({ ...data, activeTab: tab });

  // Collapsing a parent category also collapses everything nested under it.
  // Expanding a parent leaves children as they were.
  const toggleCollapse = (key) => {
    const nowCollapsed = !data.collapsed[key];
    const newCollapsed = { ...data.collapsed, [key]: nowCollapsed };
    if (nowCollapsed) {
      const cats = data.flatCategories || Object.keys(data.todos.flat);
      const idx = cats.indexOf(key);
      if (idx !== -1) {
        getChildCategories(cats, data.categoryIndents, idx).forEach(child => { newCollapsed[child] = true; });
      }
    }
    persist({ ...data, collapsed: newCollapsed });
  };

  const toggleNoteCollapse = (key) => {
    const cur = data.noteCollapsed || {};
    const nowCollapsed = !cur[key];
    const newCollapsed = { ...cur, [key]: nowCollapsed };
    if (nowCollapsed) {
      const cats = data.noteCategories || DEFAULT_NOTE_CATEGORIES;
      const idx = cats.indexOf(key);
      if (idx !== -1) {
        getChildCategories(cats, data.noteIndents, idx).forEach(child => { newCollapsed[child] = true; });
      }
    }
    persist({ ...data, noteCollapsed: newCollapsed });
  };

  const toggleHiddenNested = (key) => {
    const cur = data.hiddenNested || {};
    persist({ ...data, hiddenNested: { ...cur, [key]: !cur[key] } });
  };
  const toggleNoteHiddenNested = (key) => {
    const cur = data.noteHiddenNested || {};
    persist({ ...data, noteHiddenNested: { ...cur, [key]: !cur[key] } });
  };
  const toggleLibraryHiddenNested = (key) => {
    const cur = data.libraryHiddenNested || {};
    persist({ ...data, libraryHiddenNested: { ...cur, [key]: !cur[key] } });
  };

  // ─── SCHEDULE CRUD ───
  const addScheduleItem = (dayKey, item) => {
    const newItem = { id: uid(), ...item, bold: false, category: item.category || "Personal" };
    if (item.recurrence === "none") newItem.eventDate = viewingMonday;
    else if (item.recurrence === "biweekly") newItem.anchorDate = viewingMonday;
    persist({ ...data, schedule: { ...data.schedule, [dayKey]: sortByTime([...data.schedule[dayKey], newItem]) } });
    setModal(null);
  };

  const editScheduleItem = (dayKey, itemId, updates) => {
    const { newDate, ...fields } = updates;
    // Determine whether this edit moves the event to a different day
    let targetDay = dayKey;
    let targetMonday = null;
    if (newDate) {
      const info = dateStrToDayInfo(newDate);
      if (info) { targetDay = info.dayName; targetMonday = info.mondayStr; }
    }

    const newSchedule = { ...data.schedule };
    const original = (newSchedule[dayKey] || []).find(it => it.id === itemId);
    if (!original) { setModal(null); return; }

    const updated = { ...original, ...fields };
    if (fields.recurrence === "none") {
      updated.eventDate = targetMonday || updated.eventDate || viewingMonday;
      delete updated.anchorDate;
    }
    if (fields.recurrence === "biweekly" && !updated.anchorDate) updated.anchorDate = viewingMonday;
    if (fields.recurrence === "weekly") { delete updated.eventDate; delete updated.anchorDate; }
    if (!fields.endDate) delete updated.endDate;

    if (targetDay !== dayKey) {
      // Move between day arrays
      newSchedule[dayKey] = (newSchedule[dayKey] || []).filter(it => it.id !== itemId);
      newSchedule[targetDay] = sortByTime([...(newSchedule[targetDay] || []), updated]);
    } else {
      newSchedule[dayKey] = sortByTime((newSchedule[dayKey] || []).map(it => it.id === itemId ? updated : it));
    }

    persist({ ...data, schedule: newSchedule });
    setModal(null);
  };

  const saveScheduleOverride = (dayKey, itemId, overrideFields) => {
    const items = data.schedule[dayKey].map(it => {
      if (it.id !== itemId) return it;
      const weekOverrides = { ...(it.weekOverrides || {}) };
      weekOverrides[viewingMonday] = overrideFields;
      return { ...it, weekOverrides };
    });
    persist({ ...data, schedule: { ...data.schedule, [dayKey]: items } });
    setModal(null);
  };

  const revertScheduleOverride = (dayKey, itemId) => {
    const items = data.schedule[dayKey].map(it => {
      if (it.id !== itemId) return it;
      const weekOverrides = { ...(it.weekOverrides || {}) };
      delete weekOverrides[viewingMonday];
      return { ...it, weekOverrides };
    });
    persist({ ...data, schedule: { ...data.schedule, [dayKey]: items } });
    setModal(null);
  };

  const getEffectiveEvent = (item) => {
    const override = item.weekOverrides?.[viewingMonday];
    if (!override) return item;
    return { ...item, ...override };
  };

  const deleteScheduleItem = (dayKey, itemId) => {
    persist({ ...data, schedule: { ...data.schedule, [dayKey]: data.schedule[dayKey].filter(it => it.id !== itemId) } });
    setModal(null);
  };

  const toggleSkipScheduleItem = (dayKey, itemId) => {
    const items = data.schedule[dayKey].map(it => {
      if (it.id !== itemId) return it;
      const skipDates = it.skipDates || [];
      const alreadySkipped = skipDates.includes(viewingMonday);
      return { ...it, skipDates: alreadySkipped ? skipDates.filter(d => d !== viewingMonday) : [...skipDates, viewingMonday] };
    });
    persist({ ...data, schedule: { ...data.schedule, [dayKey]: items } });
    setModal(null);
  };

  // ─── TODO CRUD ───
  const addTodoItem = (section, subKey, item) => {
    const newItem = { id: uid(), text: item.text, bold: item.bold, checked: false };
    if (item.color && item.color !== "none") newItem.color = item.color;
    if (item.plannedDay) { newItem.plannedDay = item.plannedDay; newItem.plannedWeek = item.plannedWeek || viewingMonday; }
    const newTodos = { ...data.todos };
    if (section === "priority") newTodos.priority = { ...newTodos.priority, [subKey]: [...newTodos.priority[subKey], newItem] };
    else newTodos.flat = { ...newTodos.flat, [subKey]: [...newTodos.flat[subKey], newItem] };
    persist({ ...data, todos: newTodos });
    setModal(null);
  };

  const editTodoItem = (section, subKey, itemId, updates) => {
    const newTodos = { ...data.todos };
    const colorVal = updates.color && updates.color !== "none" ? updates.color : undefined;

    // "Mark completed" short-circuits the rest: the item leaves the list and
    // moves to the completed log, carrying any edits made in the same save.
    if (updates.completed) {
      const safeTodos = JSON.parse(JSON.stringify(data.todos));
      const list = section === "priority" ? safeTodos.priority : safeTodos.flat;
      const existing = (list[subKey] || []).find(it => it.id === itemId);
      if (!existing) { setModal(null); return; }
      list[subKey] = list[subKey].filter(it => it.id !== itemId);
      const completedItem = {
        ...existing,
        text: updates.text ?? existing.text,
        bold: updates.bold ?? existing.bold,
        checked: true,
        completedAt: Date.now(),
        completedWeek: viewingMonday,
        fromSection: section,
        fromKey: subKey,
      };
      if (colorVal) completedItem.color = colorVal; else delete completedItem.color;
      if (updates.plannedDay) { completedItem.plannedDay = updates.plannedDay; completedItem.plannedWeek = updates.plannedWeek || viewingMonday; }
      else { delete completedItem.plannedDay; delete completedItem.plannedWeek; delete completedItem.plannedOrder; }
      persist({ ...data, todos: safeTodos, completed: [...data.completed, completedItem] });
      setModal(null);
      return;
    }

    const applyPlanned = (item) => {
      if (updates.plannedDay) {
        item.plannedDay = updates.plannedDay;
        item.plannedWeek = updates.plannedWeek || viewingMonday;
      } else {
        delete item.plannedDay; delete item.plannedWeek; delete item.plannedOrder;
      }
      return item;
    };
    const applyLater = (it, toPriority) => {
      if (toPriority) delete it.later;
      else if (updates.later !== undefined) { if (updates.later) it.later = true; else delete it.later; }
      return it;
    };
    if (updates.moveTarget && updates.moveTarget !== subKey) {
      const sourceList = section === "priority" ? newTodos.priority : newTodos.flat;
      const item = sourceList[subKey].find(it => it.id === itemId);
      sourceList[subKey] = sourceList[subKey].filter(it => it.id !== itemId);
      const isPriorityTarget = PRIORITIES.includes(updates.moveTarget);
      const targetSection = isPriorityTarget ? newTodos.priority : newTodos.flat;
      const updated = { ...item, text: updates.text, bold: updates.bold };
      if (colorVal) updated.color = colorVal; else delete updated.color;
      applyPlanned(updated);
      applyLater(updated, isPriorityTarget);
      targetSection[updates.moveTarget] = [...targetSection[updates.moveTarget], updated];
    } else {
      const list = section === "priority" ? newTodos.priority : newTodos.flat;
      list[subKey] = list[subKey].map(it => {
        if (it.id !== itemId) return it;
        const updated = { ...it, text: updates.text, bold: updates.bold };
        if (colorVal) updated.color = colorVal; else delete updated.color;
        applyPlanned(updated);
        applyLater(updated, section === "priority");
        return updated;
      });
    }
    persist({ ...data, todos: newTodos });
    setModal(null);
  };

  const deleteTodoItem = (section, subKey, itemId) => {
    const newTodos = { ...data.todos };
    if (section === "priority") newTodos.priority[subKey] = newTodos.priority[subKey].filter(it => it.id !== itemId);
    else newTodos.flat[subKey] = newTodos.flat[subKey].filter(it => it.id !== itemId);
    persist({ ...data, todos: newTodos });
    setModal(null);
  };

  const checkTodoItem = (section, subKey, itemId) => {
    const newTodos = { ...data.todos };
    let item;
    if (section === "priority") {
      item = newTodos.priority[subKey].find(it => it.id === itemId);
      newTodos.priority[subKey] = newTodos.priority[subKey].filter(it => it.id !== itemId);
    } else {
      item = newTodos.flat[subKey].find(it => it.id === itemId);
      newTodos.flat[subKey] = newTodos.flat[subKey].filter(it => it.id !== itemId);
    }
    const completedItem = { ...item, checked: true, completedAt: Date.now(), completedWeek: viewingMonday, fromSection: section, fromKey: subKey };
    persist({ ...data, todos: newTodos, completed: [...data.completed, completedItem] });
  };

  const uncheckCompleted = (itemId) => {
    const item = data.completed.find(it => it.id === itemId);
    if (!item) return;
    const newCompleted = data.completed.filter(it => it.id !== itemId);
    const restored = { id: item.id, text: item.text, bold: item.bold, checked: false };
    ["color", "plannedDay", "plannedWeek", "plannedOrder", "later"].forEach(k => { if (item[k] !== undefined) restored[k] = item[k]; });
    const newTodos = { ...data.todos };
    const priKey = item.fromKey === "Very High" ? "High" : item.fromKey === "Med" ? "Low" : item.fromKey;
    if (item.fromSection === "priority" && newTodos.priority[priKey]) {
      newTodos.priority[priKey] = [...newTodos.priority[priKey], restored];
    } else if (item.fromSection === "flat" && newTodos.flat[item.fromKey]) {
      newTodos.flat[item.fromKey] = [...newTodos.flat[item.fromKey], restored];
    } else {
      newTodos.priority.Low = [...(newTodos.priority.Low || []), restored];
    }
    persist({ ...data, todos: newTodos, completed: newCompleted });
  };

  // ─── CATEGORY MANAGEMENT (todos) ───
  const handleManageCategories = ({ finalOrder, renames, deletions, additions, indents: newIndents }) => {
    const newTodos = JSON.parse(JSON.stringify(data.todos));
    const newCollapsed = { ...data.collapsed };
    let newHidden = { ...(data.hiddenNested || {}) };
    let newLaterOpen = { ...(data.laterOpen || {}) };
    let newCompleted = [...data.completed];
    Object.entries(renames).forEach(([oldName, newName]) => {
      if (newTodos.flat[oldName]) { newTodos.flat[newName] = newTodos.flat[oldName]; delete newTodos.flat[oldName]; }
      if (newCollapsed[oldName] !== undefined) { newCollapsed[newName] = newCollapsed[oldName]; delete newCollapsed[oldName]; }
      newHidden = renameKeyIn(newHidden, oldName, newName);
      newLaterOpen = renameKeyIn(newLaterOpen, oldName, newName);
      newCompleted = newCompleted.map(item => item.fromSection === "flat" && item.fromKey === oldName ? { ...item, fromKey: newName } : item);
    });
    deletions.forEach(cat => { delete newTodos.flat[cat]; delete newCollapsed[cat]; });
    additions.forEach(cat => { if (!newTodos.flat[cat]) newTodos.flat[cat] = []; });
    const reorderedFlat = {};
    finalOrder.forEach(name => { reorderedFlat[name] = newTodos.flat[name] || []; });
    persist({ ...data, todos: { ...newTodos, flat: reorderedFlat }, collapsed: newCollapsed, hiddenNested: newHidden, laterOpen: newLaterOpen, completed: newCompleted, flatCategories: finalOrder, categoryIndents: newIndents || {} });
    setModal(null);
  };

  // ─── NOTES CRUD ───
  const getWeekNotes = () => (data.notes || {})[viewingMonday] || {};

  const addNoteEntry = (category, text, title, prefs) => {
    const notes = JSON.parse(JSON.stringify(data.notes || {}));
    if (!notes[viewingMonday]) notes[viewingMonday] = {};
    if (!notes[viewingMonday][category]) notes[viewingMonday][category] = [];
    const now = Date.now();
    notes[viewingMonday][category].push(withLinkPrefs(withTitle({ id: uid(), text, createdAt: now, updatedAt: now }, title), prefs));
    persist({ ...data, notes });
    setModal(null);
  };

  const editNoteEntry = (category, entryId, text, title, weekKey, prefs) => {
    savePanel({ kind: "note", category, weekKey: weekKey || viewingMonday, entryId }, text, title, prefs);
    setModal(null);
  };

  const deleteNoteEntry = (category, entryId, weekKey) => {
    const wk = weekKey || viewingMonday;
    const notes = JSON.parse(JSON.stringify(data.notes || {}));
    const catEntries = notes[wk]?.[category];
    if (!catEntries) return;
    notes[wk][category] = catEntries.filter(e => e.id !== entryId);
    persist({ ...data, notes });
    setModal(null);
  };

  // ─── NOTE CATEGORY MANAGEMENT ───
  const handleManageNoteCategories = ({ finalOrder, renames, deletions, additions, indents: newIndents }) => {
    const notes = JSON.parse(JSON.stringify(data.notes || {}));
    const newNoteCollapsed = { ...(data.noteCollapsed || {}) };
    // Apply renames and deletions across ALL weeks
    Object.keys(notes).forEach(weekKey => {
      Object.entries(renames).forEach(([oldName, newName]) => {
        if (notes[weekKey][oldName]) { notes[weekKey][newName] = notes[weekKey][oldName]; delete notes[weekKey][oldName]; }
      });
      deletions.forEach(cat => { delete notes[weekKey][cat]; });
    });
    Object.entries(renames).forEach(([oldName, newName]) => {
      if (newNoteCollapsed[oldName] !== undefined) { newNoteCollapsed[newName] = newNoteCollapsed[oldName]; delete newNoteCollapsed[oldName]; }
    });
    deletions.forEach(cat => { delete newNoteCollapsed[cat]; });
    let newNoteHidden = { ...(data.noteHiddenNested || {}) };
    Object.entries(renames).forEach(([o, n]) => { newNoteHidden = renameKeyIn(newNoteHidden, o, n); });
    persist({ ...data, notes, noteCategories: finalOrder, noteCollapsed: newNoteCollapsed, noteHiddenNested: newNoteHidden, noteIndents: newIndents || {} });
    syncPanelsAfterCategoryChange("note", renames, deletions);
    setModal(null);
  };

  // ─── LIBRARY CRUD ───
  const libraryCategories = data.libraryCategories || DEFAULT_LIBRARY_CATEGORIES;

  const addLibraryEntry = (category, text, title, prefs) => {
    const library = JSON.parse(JSON.stringify(data.library || {}));
    if (!library[category]) library[category] = [];
    const now = Date.now();
    library[category].push(withLinkPrefs(withTitle({ id: uid(), text, createdAt: now, updatedAt: now }, title), prefs));
    persist({ ...data, library });
    setModal(null);
  };

  const editLibraryEntry = (category, entryId, text, title, prefs) => {
    savePanel({ kind: "library", category, weekKey: null, entryId }, text, title, prefs);
    setModal(null);
  };

  const deleteLibraryEntry = (category, entryId) => {
    const library = JSON.parse(JSON.stringify(data.library || {}));
    const catEntries = library[category];
    if (!catEntries) return;
    library[category] = catEntries.filter(e => e.id !== entryId);
    persist(dropLinksToPage({ ...data, library }, entryId));
    setModal(null);
  };

  // ─── FLOATING NOTE PANELS ───
  // A panel holds tabs: [{ kind, category, weekKey, entryId, history }]. The
  // panel's own kind/category/entryId/… always mirror its active tab.
  const findPanelTab = (kind, entryId) => {
    for (const p of floatingNotes) {
      const idx = (p.tabs || []).findIndex(t => t.kind === kind && t.entryId === entryId);
      if (idx !== -1) return { panel: p, idx };
    }
    return null;
  };
  const findPanelFor = (kind, entryId) => findPanelTab(kind, entryId)?.panel || null;
  const tabLabel = (t) => {
    const e = lookupEntry(t);
    return e ? entryLabel(e) : (t.kind === "note" ? "New note" : "New page");
  };
  const panelWithActive = (p, tabs, idx, entryOverride) => {
    const t = tabs[idx];
    const e = entryOverride || lookupEntry(t);
    return {
      ...p, tabs, activeIdx: idx,
      kind: t.kind, category: t.category, weekKey: t.kind === "note" ? t.weekKey : null,
      entryId: t.entryId, isNew: !e, history: t.history || [],
      initialText: e?.text || "", initialTitle: e?.title || "", initialPrefs: prefsOf(e),
    };
  };
  const updatePanel = (pid, fn) => setFloatingNotes(list => list.map(p => (p.pid === pid ? fn(p) : p)));
  const selectPanelTab = (pid, i) => updatePanel(pid, p => (p.tabs[i] ? panelWithActive(p, p.tabs, i) : p));
  const closePanelTab = (pid, i) => setFloatingNotes(list => list.flatMap(p => {
    if (p.pid !== pid) return [p];
    const tabs = p.tabs.filter((_, j) => j !== i);
    if (!tabs.length) return [];
    const ni = i === p.activeIdx ? Math.min(i, tabs.length - 1) : (i < p.activeIdx ? p.activeIdx - 1 : p.activeIdx);
    return [panelWithActive(p, tabs, ni)];
  }));
  const newPanelTab = (pid) => updatePanel(pid, p => {
    const t = p.tabs[p.activeIdx];
    const nt = { kind: t.kind, category: t.category, weekKey: t.weekKey, entryId: uid(), history: [] };
    return panelWithActive(p, [...p.tabs, nt], p.tabs.length);
  });
  const addPanelTab = (pid, ref) => {
    const hit = findPanelTab(ref.kind, ref.entry.id);
    if (hit) { focusPanel(hit.panel.pid); selectPanelTab(hit.panel.pid, hit.idx); return; }
    updatePanel(pid, p => {
      const nt = { kind: ref.kind, category: ref.category, weekKey: ref.kind === "note" ? ref.weekKey : null, entryId: ref.entry.id, history: [] };
      return panelWithActive(p, [...p.tabs, nt], p.tabs.length, ref.entry);
    });
  };

  const focusPanel = (pid) => {
    zCounterRef.current += 1;
    const z = zCounterRef.current;
    setFloatingNotes(list => list.map(p => (p.pid === pid ? { ...p, z } : p)));
  };

  const openFloating = ({ kind, category, weekKey, entry, text, title, prefs, tabs, activeIdx }) => {
    if (!tabs) {
      const hit = entry && findPanelTab(kind, entry.id);
      if (hit) { focusPanel(hit.panel.pid); selectPanelTab(hit.panel.pid, hit.idx); setModal(null); return; }
    }
    zCounterRef.current += 1;
    const n = floatingNotes.length;
    const { w, h } = defaultPanelSize();
    const initialPos = {
      x: Math.max(16, window.innerWidth - w - 40 - n * 28),
      y: Math.max(16, Math.min(70 + n * 28, window.innerHeight - h - 20)),
    };
    // new notes get their id up front so autosave upserts one entry
    const panelTabs = tabs || [{ kind, category, weekKey: kind === "note" ? weekKey : null, entryId: entry ? entry.id : uid(), history: [] }];
    const idx = tabs ? Math.min(activeIdx || 0, tabs.length - 1) : 0;
    const panel = panelWithActive({ pid: uid(), initialPos, pos: initialPos, z: zCounterRef.current }, panelTabs, idx, tabs ? undefined : (entry || undefined));
    if (!tabs) {
      panel.initialText = text ?? entry?.text ?? "";
      panel.initialTitle = title ?? entry?.title ?? "";
      panel.initialPrefs = prefs ?? prefsOf(entry);
    }
    setFloatingNotes(list => [...list, panel]);
    setModal(null);
    // A popped-out new note that already has text is saved right away
    if (panel.isNew && (panel.initialText.trim() || panel.initialTitle.trim())) savePanel(panel, panel.initialText, panel.initialTitle, panel.initialPrefs);
    else if (!panel.isNew && prefs) savePanel(panel, panel.initialText, panel.initialTitle, prefs);
  };

  const closePanel = (pid) => setFloatingNotes(list => list.filter(p => p.pid !== pid));

  // Upsert: update the entry if it exists, otherwise create it with the panel's id.
  const savePanel = (panel, rawText, rawTitle, prefs) => {
    const text = (rawText || "").trim();
    const title = (rawTitle || "").trim();
    if (!text && !title) return;
    persistUpdate(d => {
      const now = Date.now();
      if (panel.kind === "note") {
        const notes = JSON.parse(JSON.stringify(d.notes || {}));
        if (!notes[panel.weekKey]) notes[panel.weekKey] = {};
        const list = notes[panel.weekKey][panel.category] || (notes[panel.weekKey][panel.category] = []);
        const idx = list.findIndex(e => e.id === panel.entryId);
        if (idx >= 0) {
          if (list[idx].text === text && (list[idx].title || "") === title && samePrefs(list[idx], prefs)) return null;
          list[idx] = withLinkPrefs(withTitle({ ...list[idx], text, updatedAt: now }, title), prefs);
        } else {
          list.push(withLinkPrefs(withTitle({ id: panel.entryId, text, createdAt: now, updatedAt: now }, title), prefs));
        }
        return { ...d, notes };
      }
      const library = JSON.parse(JSON.stringify(d.library || {}));
      const list = library[panel.category] || (library[panel.category] = []);
      const idx = list.findIndex(e => e.id === panel.entryId);
      if (idx >= 0) {
        if (list[idx].text === text && (list[idx].title || "") === title && samePrefs(list[idx], prefs)) return null;
        const oldTitle = list[idx].title || "";
        list[idx] = withLinkPrefs(withTitle({ ...list[idx], text, updatedAt: now }, title), prefs);
        if (oldTitle && title && normTitle(oldTitle) !== normTitle(title)) {
          return renameLinks({ ...d, library }, oldTitle, title, panel.entryId);
        }
      } else {
        list.push(withLinkPrefs(withTitle({ id: panel.entryId, text, createdAt: now, updatedAt: now }, title), prefs));
      }
      return { ...d, library };
    });
  };

  const deletePanelEntry = (panel) => {
    persistUpdate(d => {
      if (panel.kind === "note") {
        const notes = JSON.parse(JSON.stringify(d.notes || {}));
        const list = notes[panel.weekKey]?.[panel.category];
        if (!list) return null;
        notes[panel.weekKey][panel.category] = list.filter(e => e.id !== panel.entryId);
        return { ...d, notes };
      }
      const library = JSON.parse(JSON.stringify(d.library || {}));
      if (!library[panel.category]) return null;
      library[panel.category] = library[panel.category].filter(e => e.id !== panel.entryId);
      return dropLinksToPage({ ...d, library }, panel.entryId);
    });
    closePanelTab(panel.pid, panel.activeIdx);
  };

  const addTodoFromNote = (todoText, cat) => {
    persistUpdate(d => {
      const newItem = { id: uid(), text: todoText, bold: false, checked: false };
      const newTodos = JSON.parse(JSON.stringify(d.todos));
      if (cat.section === "priority") newTodos.priority[cat.name] = [...(newTodos.priority[cat.name] || []), newItem];
      else newTodos.flat[cat.name] = [...(newTodos.flat[cat.name] || []), newItem];
      return { ...d, todos: newTodos };
    });
  };

  // Keep open panels pointed at the right category after a rename/delete
  const syncPanelsAfterCategoryChange = (kind, renames, deletions) => {
    setFloatingNotes(list => list.flatMap(p => {
      const active = p.tabs[p.activeIdx];
      const tabs = p.tabs
        .filter(t => !(t.kind === kind && deletions.includes(t.category)))
        .map(t => (t.kind === kind && renames[t.category] ? { ...t, category: renames[t.category] } : t));
      if (!tabs.length) return [];
      const ni = Math.max(0, tabs.findIndex(t => t.entryId === active.entryId));
      return [panelWithActive(p, tabs, ni)];
    }));
  };

  // Clicking a note card: if it's already floating, bring that panel forward
  // rather than opening a second, conflicting editor in a modal.
  const openEntry = (kind, category, entry) => {
    const hit = findPanelTab(kind, entry.id);
    if (hit) { focusPanel(hit.panel.pid); if (hit.idx !== hit.panel.activeIdx) selectPanelTab(hit.panel.pid, hit.idx); return; }
    setModal({ type: kind === "note" ? "editNote" : "editLibrary", category, entry, weekKey: kind === "note" ? viewingMonday : null });
  };

  // ─── WIKI LINKS ───
  const findLibraryPage = (d, title, preferCat) => {
    const key = normTitle(title);
    if (!key) return null;
    const cats = d.libraryCategories || DEFAULT_LIBRARY_CATEGORIES;
    const order = preferCat && cats.includes(preferCat) ? [preferCat, ...cats.filter(c => c !== preferCat)] : cats;
    for (const c of order) {
      const e = ((d.library || {})[c] || []).find(x => normTitle(x.title) === key);
      if (e) return { category: c, entry: e };
    }
    return null;
  };
  const pageExists = (t) => !!findLibraryPage(data, t);
  const linkRegistry = data.links || [];
  const findPageById = (d, id) => {
    if (!id) return null;
    for (const [c, list] of Object.entries(d.library || {})) {
      const e = (list || []).find(x => x.id === id);
      if (e) return { category: c, entry: e };
    }
    return null;
  };
  const linkVersion = Object.values(data.library || {}).map(list => list.map(e => normTitle(e.title)).join("|")).join("||")
    + "#" + linkRegistry.map(l => `${l.id}:${l.term}:${l.scope}:${l.category}:${l.pageId}`).join("|");

  // The ⌘K links that apply to an entry, each marked with whether its page exists
  const activeLinksFor = (ctx) => linkRegistry
    .filter(l => linkApplies(l, ctx))
    .map(l => ({ ...l, exists: !!findPageById(data, l.pageId) }));

  // ⌘K on some words: reuse a link with the same words, else make one —
  // pointing at a page with that title if there is one, or a page to be
  // created the first time the link is clicked.
  const createLink = (phrase, ctx) => {
    const d = dataRef.current || data;
    const existing = (d.links || []).find(l => normTitle(l.term) === normTitle(phrase));
    if (existing) return existing;
    const page = findLibraryPage(d, phrase, ctx.kind === "library" ? ctx.category : null);
    const link = {
      id: uid(), term: phrase.trim(),
      pageId: page ? page.entry.id : null,
      category: page ? page.category : (ctx.kind === "library" ? ctx.category : null),
      scope: "category", createdAt: Date.now(),
    };
    persistUpdate(dd => ({ ...dd, links: [...(dd.links || []), link] }));
    return link;
  };
  const updateLink = (id, changes) => persistUpdate(d => ({ ...d, links: (d.links || []).map(l => (l.id === id ? { ...l, ...changes } : l)) }));
  const removeLink = (id) => persistUpdate(d => {
    const strip = (e) => {
      if (!(e.linkOn || []).includes(id) && !(e.linkOff || []).includes(id)) return e;
      return withLinkPrefs(e, { linkOn: (e.linkOn || []).filter(x => x !== id), linkOff: (e.linkOff || []).filter(x => x !== id) });
    };
    const library = {};
    Object.entries(d.library || {}).forEach(([c, list]) => { library[c] = (list || []).map(strip); });
    const notes = {};
    Object.entries(d.notes || {}).forEach(([wk, cats]) => {
      notes[wk] = {};
      Object.entries(cats || {}).forEach(([c, list]) => { notes[wk][c] = (list || []).map(strip); });
    });
    return { ...d, links: (d.links || []).filter(l => l.id !== id), library, notes };
  });

  // Follow a ⌘K link: open its page, creating it on first use
  const followLinkById = (id, { from, newWindow, panelPid, history, modalTabs, modalIdx }) => {
    const d = dataRef.current || data;
    const link = (d.links || []).find(l => l.id === id);
    if (!link) return;
    const page = findPageById(d, link.pageId);
    if (page) {
      setModal(null);
      openRef({ kind: "library", category: page.category, weekKey: null, entry: page.entry }, { newWindow, panelPid, from, history, modalTabs, modalIdx });
      return;
    }
    followLink({ title: link.term, from, newWindow, panelPid, history, chosenCategory: link.category || undefined, linkId: id, modalTabs, modalIdx });
  };

  // Every entry a ⌘K link actually appears in
  const allEntryRefs = () => {
    const out = [];
    libraryCategories.forEach(c => ((data.library || {})[c] || []).forEach(e => out.push({ kind: "library", category: c, weekKey: null, entry: e })));
    Object.keys(data.notes || {}).sort().reverse().forEach(wk => noteCategories.forEach(c => ((data.notes[wk] || {})[c] || []).forEach(e => out.push({ kind: "note", category: c, weekKey: wk, entry: e }))));
    return out;
  };
  const ctxOfRef = (r) => ({ kind: r.kind, category: r.category, entryId: r.entry.id, ...prefsOf(r.entry) });
  const linkUsage = (link) => allEntryRefs().filter(r => linkApplies(link, ctxOfRef(r)) && findAutoLinks(r.entry.text, [link]).length > 0);

  // Every Library page / note whose text links here — by [[title]] or a ⌘K link
  const getBacklinks = (title, selfId) => {
    const toMe = selfId ? linkRegistry.filter(l => l.pageId === selfId) : [];
    if (!normTitle(title) && !toMe.length) return [];
    const out = [];
    const viaAuto = (r) => toMe.some(l => linkApplies(l, ctxOfRef(r)) && findAutoLinks(r.entry.text, [l]).length > 0);
    const test = (txt, r) => (normTitle(title) && linkRegexFor(title).test(txt || "")) || viaAuto(r);
    libraryCategories.forEach(c => ((data.library || {})[c] || []).forEach(e => {
      if (e.id !== selfId && test(e.text, { kind: "library", category: c, entry: e })) out.push({ kind: "library", category: c, weekKey: null, entry: e });
    }));
    Object.keys(data.notes || {}).sort().reverse().forEach(wk => noteCategories.forEach(c => ((data.notes[wk] || {})[c] || []).forEach(e => {
      if (e.id !== selfId && test(e.text, { kind: "note", category: c, entry: e })) out.push({ kind: "note", category: c, weekKey: wk, entry: e });
    })));
    return out;
  };

  const lookupEntry = (ref) => {
    const d = dataRef.current || data;
    const list = ref.kind === "note" ? (d.notes?.[ref.weekKey]?.[ref.category] || []) : (d.library?.[ref.category] || []);
    return list.find(e => e.id === (ref.entryId || ref.entry?.id)) || null;
  };

  // Replace the panel's active tab with another page (following a link / back)
  const navigatePanel = (pid, ref, history) => {
    const hit = findPanelTab(ref.kind, ref.entry.id);
    if (hit && hit.panel.pid !== pid) { focusPanel(hit.panel.pid); selectPanelTab(hit.panel.pid, hit.idx); return; }
    updatePanel(pid, p => {
      if (hit) return panelWithActive(p, p.tabs, hit.idx);
      const tabs = [...p.tabs];
      tabs[p.activeIdx] = { kind: ref.kind, category: ref.category, weekKey: ref.kind === "note" ? ref.weekKey : null, entryId: ref.entry.id, history };
      return panelWithActive(p, tabs, p.activeIdx, ref.entry);
    });
  };

  // ─── MODAL TABS ───
  const tabOfModal = (m) => {
    const kind = m.type === "addNote" || m.type === "editNote" ? "note" : "library";
    if (!m.entry && !m.draftId) m.draftId = uid();   // a new page keeps one id across tab switches
    return { kind, category: m.category, weekKey: kind === "note" ? (m.weekKey || viewingMonday) : null, entryId: m.entry?.id || m.draftId, history: m.history || [] };
  };
  const modalTabsOf = (m) => {
    const cur = tabOfModal(m);
    return m.tabs ? m.tabs.map((t, i) => (i === m.activeIdx ? cur : t)) : [cur];
  };
  const modalIdxOf = (m) => (m.tabs ? m.activeIdx : 0);
  const modalFor = (tabs, idx, entryOverride) => {
    const t = tabs[idx];
    const e = entryOverride || lookupEntry(t);
    return {
      type: t.kind === "note" ? (e ? "editNote" : "addNote") : (e ? "editLibrary" : "addLibrary"),
      category: t.category, weekKey: t.weekKey, entry: e || null, draftId: e ? undefined : t.entryId,
      history: t.history || [], tabs, activeIdx: idx,
    };
  };

  // Open a page/note. `from` (the page being left) goes onto the back history.
  // newWindow (⌘-click) = a new tab when inside a window, a new panel from a card.
  const openRef = (ref, { newWindow, panelPid, from, history = [], modalTabs, modalIdx } = {}) => {
    const nextHistory = from ? [...history, from] : history;
    const tab = { kind: ref.kind, category: ref.category, weekKey: ref.kind === "note" ? ref.weekKey : null, entryId: ref.entry.id };
    if (panelPid) {
      setModal(null);
      if (newWindow) addPanelTab(panelPid, ref); else navigatePanel(panelPid, ref, nextHistory);
      return;
    }
    const hit = findPanelTab(ref.kind, ref.entry.id);
    if (hit) { setModal(null); focusPanel(hit.panel.pid); if (hit.idx !== hit.panel.activeIdx) selectPanelTab(hit.panel.pid, hit.idx); return; }
    if (modalTabs) {
      const dup = modalTabs.findIndex(t => t.kind === tab.kind && t.entryId === tab.entryId);
      if (dup !== -1 && dup !== modalIdx) { setModal(modalFor(modalTabs, dup)); return; }
      if (newWindow) {
        const tabs = [...modalTabs, { ...tab, history: [] }];
        setModal(modalFor(tabs, tabs.length - 1, ref.entry));
        return;
      }
      const tabs = modalTabs.map((t, i) => (i === modalIdx ? { ...tab, history: nextHistory } : t));
      setModal(modalFor(tabs, modalIdx, ref.entry));
      return;
    }
    if (newWindow) { openFloating({ kind: ref.kind, category: ref.category, weekKey: ref.weekKey, entry: ref.entry }); return; }
    setModal(modalFor([{ ...tab, history: nextHistory }], 0, ref.entry));
  };

  // Follow [[title]]. Missing pages are created in the same Library category
  // when linking from a Library page; from a note, you pick the category.
  const followLink = ({ title, from, newWindow, panelPid, history, chosenCategory, linkId, modalTabs, modalIdx }) => {
    const d = dataRef.current || data;
    let target = findLibraryPage(d, title, from?.kind === "library" ? from.category : null);
    if (!target) {
      const cat = chosenCategory || (from?.kind === "library" ? from.category : null);
      if (!cat) { setModal({ type: "createPage", title, args: { title, from, newWindow, panelPid, history, linkId, modalTabs, modalIdx } }); return; }
      const now = Date.now();
      const entry = { id: uid(), title: title.trim(), text: "", createdAt: now, updatedAt: now };
      persistUpdate(dd => {
        const library = { ...(dd.library || {}) };
        library[cat] = [...(library[cat] || []), entry];
        return { ...dd, library, libraryCollapsed: { ...(dd.libraryCollapsed || {}), [cat]: false } };
      });
      target = { category: cat, entry };
    }
    if (linkId) updateLink(linkId, { pageId: target.entry.id, category: target.category });
    setModal(null);
    openRef({ kind: "library", category: target.category, weekKey: null, entry: target.entry }, { newWindow, panelPid, from, history, modalTabs, modalIdx });
  };

  const goBack = ({ history, panelPid, modalTabs, modalIdx }) => {
    const h = [...(history || [])];
    while (h.length) {
      const last = h.pop();
      const entry = lookupEntry(last);
      if (entry) { openRef({ kind: last.kind, category: last.category, weekKey: last.weekKey, entry }, { panelPid, history: h, modalTabs, modalIdx }); return; }
    }
  };
  const backLabelFor = (history) => {
    if (!history || !history.length) return null;
    const e = lookupEntry(history[history.length - 1]);
    return e ? entryLabel(e) : "Back";
  };

  // The modal editor saves its current page (if it has anything) before leaving it
  const leaveModal = (m, text, title, prefs) => {
    const kind = m.type === "addNote" || m.type === "editNote" ? "note" : "library";
    const t = tabOfModal(m);
    const src = { kind, category: t.category, weekKey: t.weekKey, entryId: t.entryId };
    if (!(text || "").trim() && !(title || "").trim()) return null;
    savePanel(src, text, title, prefs);
    return src;
  };
  const modalTabProps = (m) => {
    const tabs = modalTabsOf(m);
    const idx = modalIdxOf(m);
    return {
      tabs: tabs.map((t, i) => ({ key: t.kind + ":" + t.entryId, label: tabLabel(t), active: i === idx })),
      onTabSelect: (i, text, title, prefs) => { leaveModal(m, text, title, prefs); setModal(modalFor(tabs, i)); },
      onTabClose: (i, text, title, prefs) => {
        if (i === idx) leaveModal(m, text, title, prefs);
        const rest = tabs.filter((_, j) => j !== i);
        if (!rest.length) { setModal(null); return; }
        const ni = i === idx ? Math.min(i, rest.length - 1) : (i < idx ? idx - 1 : idx);
        setModal(modalFor(rest, ni));
      },
      onTabNew: (text, title, prefs) => {
        leaveModal(m, text, title, prefs);
        const t = tabs[idx];
        const nt = { kind: t.kind, category: t.category, weekKey: t.weekKey, entryId: uid(), history: [] };
        setModal(modalFor([...tabs, nt], tabs.length));
      },
    };
  };
  // Pop out keeps all the window's tabs
  const popOutModal = (m, text, title, prefs) => {
    leaveModal(m, text, title, prefs);
    openFloating({ tabs: modalTabsOf(m), activeIdx: modalIdxOf(m) });
  };
  const modalCtx = (m) => {
    const kind = m.type === "addNote" || m.type === "editNote" ? "note" : "library";
    return { kind, category: m.category, entryId: m.entry?.id || null };
  };
  const modalLinkProps = (m) => ({
    titleLinked: isLinkedPage(modalCtx(m).kind, m.entry),
    linkExists: pageExists,
    linkVersion,
    backlinks: m.entry ? getBacklinks(m.entry.title, m.entry.id) : [],
    onFollow: (t, nw, text, title, prefs) => followLink({ title: t, from: leaveModal(m, text, title, prefs), newWindow: nw, history: m.history || [], modalTabs: modalTabsOf(m), modalIdx: modalIdxOf(m) }),
    onOpenRef: (ref, nw, text, title, prefs) => openRef(ref, { newWindow: nw, from: leaveModal(m, text, title, prefs), history: m.history || [], modalTabs: modalTabsOf(m), modalIdx: modalIdxOf(m) }),
    onBack: m.history && m.history.length ? (text, title, prefs) => { leaveModal(m, text, title, prefs); goBack({ history: m.history, modalTabs: modalTabsOf(m), modalIdx: modalIdxOf(m) }); } : undefined,
    linkCtx: modalCtx(m),
    autoLinksFor: (prefs) => activeLinksFor({ ...modalCtx(m), ...prefs }),
    onCreateLink: (phrase) => createLink(phrase, modalCtx(m)),
    onFollowAuto: (id, nw, text, title, prefs) => followLinkById(id, { from: leaveModal(m, text, title, prefs), newWindow: nw, history: m.history || [], modalTabs: modalTabsOf(m), modalIdx: modalIdxOf(m) }),
    ...modalTabProps(m),
    backLabel: backLabelFor(m.history),
  });
  const cardLink = (kind, category, weekKey, entry) => (t, nw) =>
    followLink({ title: t, from: { kind, category, weekKey, entryId: entry.id }, newWindow: nw, history: [] });
  // ─── NOTE / PAGE CARDS ───
  // Each card can be collapsed to just its title (the default). The choice is
  // remembered per card. Cards can be dragged to reorder them in a category.
  const isEntryCollapsed = (kind, entry) => entry.collapsed ?? true;
  // Library pages that something links to (a ⌘K link or a [[title]]) show their title in green
  const linkedPageIds = (() => {
    const ids = new Set(linkRegistry.map(l => l.pageId).filter(Boolean));
    const bracketTitles = new Set();
    const scan = (e) => extractLinks(e.text).forEach(t => bracketTitles.add(normTitle(t)));
    Object.values(data.library || {}).forEach(list => (list || []).forEach(scan));
    Object.values(data.notes || {}).forEach(cats => Object.values(cats || {}).forEach(list => (list || []).forEach(scan)));
    Object.values(data.library || {}).forEach(list => (list || []).forEach(e => { if (e.title && bracketTitles.has(normTitle(e.title))) ids.add(e.id); }));
    return ids;
  })();
  const isLinkedPage = (kind, entry) => kind === "library" && !!entry && linkedPageIds.has(entry.id);
  const LINKED_GREEN = "#2E7D32";
  const setEntryCollapsed = (kind, category, weekKey, entryId, value) => persistUpdate(d => {
    if (kind === "note") {
      const list = d.notes?.[weekKey]?.[category];
      if (!list) return null;
      return { ...d, notes: { ...d.notes, [weekKey]: { ...d.notes[weekKey], [category]: list.map(e => (e.id === entryId ? { ...e, collapsed: value } : e)) } } };
    }
    const list = d.library?.[category];
    if (!list) return null;
    return { ...d, library: { ...d.library, [category]: list.map(e => (e.id === entryId ? { ...e, collapsed: value } : e)) } };
  });
  // Move a card within its category, or into another one (targetId null = to the top)
  const moveEntry = (kind, fromCat, toCat, weekKey, dragId, targetId, before) => {
    persistUpdate(d => {
      const getList = (c) => (kind === "note" ? d.notes?.[weekKey]?.[c] : d.library?.[c]) || [];
      const source = getList(fromCat);
      const moving = source.find(e => e.id === dragId);
      if (!moving) return null;
      const target = fromCat === toCat ? source : getList(toCat);
      // Library pages carry the pages tucked under them; the group lands at the
      // level of the page it's dropped next to.
      let block = [moving];
      if (kind === "library") {
        const ordSrc = orderEntries(kind, source);
        const srcLv = libraryTree(ordSrc).levels;
        const at = ordSrc.findIndex(e => e.id === dragId);
        block = [ordSrc[at]];
        for (let j = at + 1; j < ordSrc.length && srcLv[j] > srcLv[at]; j++) block.push(ordSrc[j]);
        if (targetId && block.some(e => e.id === targetId)) return null;
        const ordTgt = orderEntries(kind, target);
        const tgtLv = libraryTree(ordTgt).levels;
        const ti = targetId ? ordTgt.findIndex(e => e.id === targetId) : -1;
        let rootLevel = ti === -1 ? 0 : tgtLv[ti];
        // dropped just under a page whose sub-pages are showing → becomes its first sub-page
        if (ti !== -1 && !before && !ordTgt[ti].hideChildren && ti + 1 < ordTgt.length && tgtLv[ti + 1] > tgtLv[ti] && ordTgt[ti + 1].id !== dragId) rootLevel = tgtLv[ti] + 1;
        const shift = rootLevel - srcLv[at];
        const srcLvMap = new Map(ordSrc.map((e, k) => [e.id, srcLv[k]]));
        block = block.map(e => ({ ...e, indent: Math.max(0, Math.min(MAX_PAGE_INDENT, srcLvMap.get(e.id) + shift)) }));
      }
      const blockIds = new Set(block.map(e => e.id));
      const rest = orderEntries(kind, target).filter(e => !blockIds.has(e.id));
      let idx = 0;
      if (targetId) {
        idx = rest.findIndex(e => e.id === targetId);
        if (idx === -1) return null;
        if (!before) {
          idx += 1;
          if (kind === "library" && rest[idx - 1].hideChildren) {
            // the target's sub-pages are folded away: land after the whole group
            const lv = libraryTree(rest).levels;
            const base = lv[idx - 1];
            while (idx < rest.length && lv[idx] > base) idx++;
          }
        }
      }
      rest.splice(idx, 0, ...block);
      const posOf = new Map(rest.map((e, i) => [e.id, i]));
      const newTarget = rest.map(e => ({ ...e, pos: posOf.get(e.id) }));
      let next;
      if (kind === "note") {
        const wk = { ...d.notes[weekKey], [toCat]: newTarget };
        if (fromCat !== toCat) wk[fromCat] = source.filter(e => e.id !== dragId);
        next = { ...d, notes: { ...d.notes, [weekKey]: wk } };
      } else {
        const library = { ...d.library, [toCat]: newTarget };
        if (fromCat !== toCat) library[fromCat] = source.filter(e => !blockIds.has(e.id));
        next = { ...d, library };
      }
      if (fromCat !== toCat) {
        // open the category it landed in; links scoped to the old category follow the page
        const key = kind === "note" ? "noteCollapsed" : "libraryCollapsed";
        next[key] = { ...(d[key] || {}), [toCat]: false };
        if (kind === "library" && (d.links || []).some(l => blockIds.has(l.pageId) && l.category === fromCat)) {
          next.links = d.links.map(l => (blockIds.has(l.pageId) && l.category === fromCat ? { ...l, category: toCat } : l));
        }
      }
      return next;
    });
    if (fromCat !== toCat) {
      const movedIds = new Set([dragId]);
      if (kind === "library") {
        const src = orderEntries(kind, (dataRef.current?.library?.[toCat]) || []);
        // (after the move, the group sits together in toCat; collect it from the stored data)
        const at = src.findIndex(e => e.id === dragId);
        if (at !== -1) { const lv = libraryTree(src).levels; for (let j = at + 1; j < src.length && lv[j] > lv[at]; j++) movedIds.add(src[j].id); }
      }
      setFloatingNotes(list => list.map(p => {
        if (!(p.tabs || []).some(t => t.kind === kind && movedIds.has(t.entryId))) return p;
        const tabs = p.tabs.map(t => (t.kind === kind && movedIds.has(t.entryId) ? { ...t, category: toCat } : t));
        return { ...p, tabs, category: p.kind === kind && movedIds.has(p.entryId) ? toCat : p.category };
      }));
    }
  };
  // A category header accepts a card from another category (it goes to the top)
  const categoryDropProps = (kind, cat, weekKey) => ({
    onDragOver: e => {
      const dr = cardDragRef.current;
      if (!dr || dr.kind !== kind || dr.weekKey !== weekKey || dr.cat === cat) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const cur = cardDropRef.current;
      if (!cur || cur.header !== cat) { cardDropRef.current = { header: cat }; setCardDrop({ header: cat }); }
    },
    onDrop: e => {
      const dr = cardDragRef.current;
      if (!dr || dr.kind !== kind || dr.weekKey !== weekKey || dr.cat === cat) return;
      e.preventDefault();
      moveEntry(kind, dr.cat, cat, weekKey, dr.id, null, true);
      endCardDrag();
    },
  });
  const headerDropStyle = (cat) => (cardDrop && cardDrop.header === cat
    ? { background: "#E6F1FB", boxShadow: "inset 0 0 0 1.5px #378ADD", borderRadius: 6 } : {});
  // Expand / collapse every card in a category at once
  const setAllCollapsed = (kind, cat, weekKey, value) => persistUpdate(d => {
    if (kind === "note") {
      const list = d.notes?.[weekKey]?.[cat];
      if (!list) return null;
      return { ...d, notes: { ...d.notes, [weekKey]: { ...d.notes[weekKey], [cat]: list.map(e => ({ ...e, collapsed: value })) } } };
    }
    const list = d.library?.[cat];
    if (!list) return null;
    return { ...d, library: { ...d.library, [cat]: list.map(e => ({ ...e, collapsed: value })) } };
  });
  const expandAllButton = (kind, cat, weekKey, entries) => {
    if (!entries.length) return null;
    const anyCollapsed = entries.some(e => isEntryCollapsed(kind, e));
    return (
      <button onClick={e => { e.stopPropagation(); setAllCollapsed(kind, cat, weekKey, !anyCollapsed); }}
        title={anyCollapsed ? "Show every note in this category" : "Collapse every note to its title"}
        data-expand-all={cat}
        style={{ fontSize: 12, padding: "1px 7px", marginLeft: 10, border: "none", background: "transparent", color: "#999996", cursor: "pointer" }}
        onMouseEnter={e => { e.currentTarget.style.color = "#444441"; }}
        onMouseLeave={e => { e.currentTarget.style.color = "#999996"; }}
      >{anyCollapsed ? "expand all" : "collapse all"}</button>
    );
  };
  const endCardDrag = () => { cardDragRef.current = null; cardDropRef.current = null; setCardDrag(null); setCardDrop(null); };

  // ─── LIBRARY PAGE NESTING ───
  // Each page can sit up to 3 steps to the right, under the page above it.
  // Stored as `indent`; a page can never be more than one step deeper than
  // the page above it, so the effective level is worked out in order.
  const MAX_PAGE_INDENT = 3;
  const libraryTree = (ordered) => {
    const levels = [];
    ordered.forEach((e, i) => {
      const want = Math.max(0, Math.min(MAX_PAGE_INDENT, e.indent || 0));
      levels.push(i === 0 ? 0 : Math.min(want, levels[i - 1] + 1));
    });
    // children count + which pages are hidden under a folded parent
    const childCount = ordered.map((_, i) => { let n = 0; for (let j = i + 1; j < ordered.length && levels[j] > levels[i]; j++) n++; return n; });
    const hidden = new Set();
    ordered.forEach((e, i) => {
      if (!e.hideChildren || hidden.has(e.id)) return;
      for (let j = i + 1; j < ordered.length && levels[j] > levels[i]; j++) hidden.add(ordered[j].id);
    });
    return { levels, childCount, hidden };
  };
  const setPageIndent = (cat, entryId, delta) => persistUpdate(d => {
    const list = d.library?.[cat];
    if (!list) return null;
    const ordered = orderEntries("library", list);
    const { levels } = libraryTree(ordered);
    const i = ordered.findIndex(e => e.id === entryId);
    if (i === -1) return null;
    const cur = levels[i];
    const max = i === 0 ? 0 : Math.min(MAX_PAGE_INDENT, levels[i - 1] + 1);
    const nextLevel = Math.max(0, Math.min(max, cur + delta));
    if (nextLevel === cur) return null;
    const shift = nextLevel - cur;
    // the page's own sub-pages move with it
    const ids = new Set([entryId]);
    for (let j = i + 1; j < ordered.length && levels[j] > cur; j++) ids.add(ordered[j].id);
    const lvl = new Map(ordered.map((e, k) => [e.id, levels[k]]));
    return { ...d, library: { ...d.library, [cat]: list.map(e => (ids.has(e.id) ? { ...e, indent: Math.max(0, Math.min(MAX_PAGE_INDENT, lvl.get(e.id) + shift)) } : e)) } };
  });
  const togglePageChildren = (cat, entryId) => persistUpdate(d => {
    const list = d.library?.[cat];
    if (!list) return null;
    return { ...d, library: { ...d.library, [cat]: list.map(e => (e.id === entryId ? { ...e, hideChildren: !e.hideChildren } : e)) } };
  });

  const renderEntryCard = (kind, cat, weekKey, entry, cc, tree) => {
    const level = tree ? tree.level : 0;
    const collapsed = isEntryCollapsed(kind, entry);
    const label = entry.title || entryLabel(entry);
    const sameList = (dr) => dr && dr.kind === kind && dr.weekKey === weekKey && dr.id !== entry.id;
    return (
      <div key={entry.id} data-entry-id={entry.id} data-collapsed={collapsed ? "1" : "0"}
        draggable={!isMobile}
        onDragStart={e => {
          cardDragRef.current = { kind, cat, weekKey, id: entry.id };
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", entry.id);
          setTimeout(() => setCardDrag(entry.id), 0);
        }}
        onDragEnd={endCardDrag}
        onDragOver={e => {
          if (!sameList(cardDragRef.current)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const r = e.currentTarget.getBoundingClientRect();
          const before = e.clientY < r.top + r.height / 2;
          const cur = cardDropRef.current;
          if (!cur || cur.id !== entry.id || cur.before !== before) {
            cardDropRef.current = { id: entry.id, before };
            setCardDrop({ id: entry.id, before });
          }
        }}
        onDrop={e => {
          const dr = cardDragRef.current, tgt = cardDropRef.current;
          if (!sameList(dr) || !tgt) return;
          e.preventDefault();
          moveEntry(kind, dr.cat, cat, weekKey, dr.id, tgt.id, tgt.before);
          endCardDrag();
        }}
        style={{
        position: "relative",
        marginLeft: level * 32,
        opacity: cardDrag === entry.id ? 0.4 : 1,
        padding: collapsed ? "7px 14px 7px 30px" : "10px 14px 10px 30px", marginBottom: collapsed ? 6 : 8,
        background: cc.bg, borderRadius: 8,
        borderLeft: `3px solid ${cc.text}`,
        cursor: "pointer",
        outline: isHighlighted(entry.id) ? "2px solid #E8B931" : "2px solid transparent",
        outlineOffset: 2,
        transition: "box-shadow 0.15s, outline-color 0.6s",
      }}
        onClick={() => openEntry(kind, cat, entry)}
        onMouseEnter={e => e.currentTarget.style.boxShadow = "0 1px 4px rgba(0,0,0,0.08)"}
        onMouseLeave={e => e.currentTarget.style.boxShadow = "none"}
      >
        {level > 0 && (
          <div aria-hidden style={{ position: "absolute", left: -20, top: collapsed ? -6 : -8, width: 14, height: collapsed ? 24 : 26,
            borderLeft: "1.5px solid #D9D2C5", borderBottom: "1.5px solid #D9D2C5", borderBottomLeftRadius: 6, pointerEvents: "none" }} />
        )}
        {tree && (
          <div className="page-indent" onClick={e => e.stopPropagation()} style={{ position: "absolute", right: 8, top: collapsed ? 5 : 8, zIndex: 2, display: "flex", gap: 2, background: "#FFFDFA", borderRadius: 6, padding: "1px 3px", boxShadow: "0 0 0 1px #E3DDD2, 0 1px 3px rgba(60,40,10,0.10)" }}>
            <button data-outdent onClick={() => setPageIndent(cat, entry.id, -1)} disabled={level === 0}
              title="Move left (out from under the page above)" style={indentBtn(level === 0)}>⇤</button>
            <button data-indent onClick={() => setPageIndent(cat, entry.id, 1)} disabled={!tree.canIndent}
              title="Move right (tuck under the page above)" style={indentBtn(!tree.canIndent)}>⇥</button>
          </div>
        )}
        {cardDrop && cardDrop.id === entry.id && (
          <div style={{
            position: "absolute", left: -3, right: 0, [cardDrop.before ? "top" : "bottom"]: collapsed ? -5 : -6,
            height: 3, background: "#185FA5", borderRadius: 2, pointerEvents: "none",
          }} />
        )}
        <button
          onClick={e => { e.stopPropagation(); setEntryCollapsed(kind, cat, weekKey, entry.id, !collapsed); }}
          title={collapsed ? "Show this note" : "Collapse to the title"}
          aria-label={collapsed ? "Expand" : "Collapse"}
          style={{
            position: "absolute", left: 6, top: collapsed ? 6 : 9, width: 20, height: 20, padding: 0,
            border: "none", background: "transparent", color: cc.text, fontSize: 12, lineHeight: "20px",
            cursor: "pointer", borderRadius: 4, opacity: 0.75,
          }}>{collapsed ? "▶" : "▼"}</button>
        {collapsed ? (
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, minWidth: 0 }}>
            <span style={{
              fontSize: entry.title ? 16 : 15, fontWeight: entry.title ? 600 : 400, color: isLinkedPage(kind, entry) ? LINKED_GREEN : entry.title ? "#2B2B2B" : "#444441",
              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: "0 1 auto", minWidth: 0,
            }}>{label}</span>
            {tree && tree.children > 0 && <PageFold tree={tree} entry={entry} onClick={() => togglePageChildren(cat, entry.id)} />}
            <span style={{ fontSize: 12, color: cc.text, opacity: 0.7, whiteSpace: "nowrap", marginLeft: "auto" }}>
              {formatNoteTimestamp(entry.createdAt)}
              {findPanelFor(kind, entry.id) && <span style={{ marginLeft: 8, fontWeight: 600 }}>⧉</span>}
            </span>
          </div>
        ) : (
          <>
            {entry.title && (
              <div style={{ fontSize: 16, fontWeight: 600, color: isLinkedPage(kind, entry) ? LINKED_GREEN : "#2B2B2B", marginBottom: entry.text ? 4 : 0 }}
                title={isLinkedPage(kind, entry) ? "Other notes link to this page" : undefined}>{entry.title}
                {tree && tree.children > 0 && <PageFold tree={tree} entry={entry} onClick={() => togglePageChildren(cat, entry.id)} />}</div>
            )}
            {entry.text && (
              <div style={{ fontSize: 15, lineHeight: 1.6, color: "#2B2B2B", whiteSpace: "pre-wrap" }}>
                <FormattedText onLink={cardLink(kind, cat, weekKey, entry)} linkExists={pageExists} {...cardAutoProps(kind, cat, weekKey, entry)}>{entry.text}</FormattedText>
              </div>
            )}
            <div style={{ fontSize: 12, color: cc.text, marginTop: 6, opacity: 0.7 }}>
              {formatNoteTimestamp(entry.createdAt)}
              {entry.updatedAt && entry.updatedAt !== entry.createdAt && (
                <span style={{ marginLeft: 8 }}>(edited {formatNoteTimestamp(entry.updatedAt)})</span>
              )}
              {findPanelFor(kind, entry.id) && (
                <span style={{ marginLeft: 8, fontWeight: 600 }}>⧉ open in panel</span>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  const indentBtn = (off) => ({ fontSize: 13, lineHeight: 1, padding: "2px 5px", border: "none", background: "transparent",
    color: off ? "#CFC9BE" : "#8A8680", cursor: off ? "default" : "pointer", borderRadius: 4 });
  const PageFold = ({ tree, entry, onClick }) => (
    <button data-page-fold onClick={e => { e.stopPropagation(); onClick(); }}
      title={entry.hideChildren ? `Show ${tree.children} page${tree.children === 1 ? "" : "s"} underneath` : "Hide the pages underneath"}
      style={{ fontSize: 12, lineHeight: 1, padding: "2px 6px", marginLeft: 8, border: "none", background: "transparent", color: "#A8A29A", cursor: "pointer", borderRadius: 6, fontWeight: 400, whiteSpace: "nowrap" }}
    >{entry.hideChildren ? `⊕ ${tree.children}` : "⊖"}</button>
  );

  const cardAutoProps = (kind, category, weekKey, entry) => ({
    autoLinks: activeLinksFor({ kind, category, entryId: entry.id, ...prefsOf(entry) }),
    onAutoLink: (id, nw) => followLinkById(id, { from: { kind, category, weekKey, entryId: entry.id }, newWindow: nw, history: [] }),
  });

  // ─── SEARCH NAVIGATION ───
  // Categories this one is nested under (nearest parent first)
  const getAncestorCategories = (categories, indents, index) => {
    const out = [];
    let level = (indents || {})[categories[index]] || 0;
    for (let i = index - 1; i >= 0 && level > 0; i--) {
      const l = (indents || {})[categories[i]] || 0;
      if (l < level) { out.push(categories[i]); level = l; }
    }
    return out;
  };

  const weekOffsetFor = (mondayStr) => {
    const [y, m, d] = mondayStr.split("-").map(Number);
    const [y0, m0, d0] = getMondayStr(0).split("-").map(Number);
    return Math.round((new Date(y, m - 1, d) - new Date(y0, m0 - 1, d0)) / (7 * 86400000));
  };

  // Switch to the right tab/week and un-collapse / un-hide whatever is
  // hiding the entry — all in one save — then flash it.
  const goToSearchResult = (r) => {
    setSearchOpen(false);
    setModal(null);
    persistUpdate(d => {
      const next = { ...d };
      if (r.kind === "todo" || r.kind === "completed") {
        next.activeTab = "todo";
        const collapsed = { ...(d.collapsed || {}) };
        if (r.kind === "completed") {
          next.showAllCompleted = true;
        } else if (r.section === "priority") {
          collapsed.anytime = false;
          collapsed["pri_" + r.key] = false;
        } else {
          collapsed[r.key] = false;
          if (r.later) next.laterOpen = { ...(d.laterOpen || {}), [r.key]: true };
          const cats = d.flatCategories || Object.keys(d.todos.flat);
          const idx = cats.indexOf(r.key);
          if (idx !== -1) {
            const hidden = { ...(d.hiddenNested || {}) };
            getAncestorCategories(cats, d.categoryIndents, idx).forEach(a => { hidden[a] = false; });
            next.hiddenNested = hidden;
          }
        }
        next.collapsed = collapsed;
      } else if (r.kind === "note") {
        next.activeTab = "notes";
        const wkNotes = d.notes?.[r.week]?.[r.key];
        if (wkNotes) next.notes = { ...d.notes, [r.week]: { ...d.notes[r.week], [r.key]: wkNotes.map(e => (e.id === r.id ? { ...e, collapsed: false } : e)) } };
        next.noteCollapsed = { ...(d.noteCollapsed || {}), [r.key]: false };
        const cats = d.noteCategories || DEFAULT_NOTE_CATEGORIES;
        const idx = cats.indexOf(r.key);
        if (idx !== -1) {
          const hidden = { ...(d.noteHiddenNested || {}) };
          getAncestorCategories(cats, d.noteIndents, idx).forEach(a => { hidden[a] = false; });
          next.noteHiddenNested = hidden;
        }
      } else if (r.kind === "library") {
        next.activeTab = "library";
        const libList = d.library?.[r.key];
        if (libList) {
          // also unfold any parent page it's tucked under
          const ordered = orderEntries("library", libList);
          const { levels } = libraryTree(ordered);
          const at = ordered.findIndex(e => e.id === r.id);
          const open = new Set();
          for (let j = at - 1, lv = levels[at]; j >= 0 && lv > 0; j--) if (levels[j] < lv) { open.add(ordered[j].id); lv = levels[j]; }
          next.library = { ...d.library, [r.key]: libList.map(e => (e.id === r.id ? { ...e, collapsed: false } : open.has(e.id) ? { ...e, hideChildren: false } : e)) };
        }
        next.libraryCollapsed = { ...(d.libraryCollapsed || {}), [r.key]: false };
        const cats = d.libraryCategories || DEFAULT_LIBRARY_CATEGORIES;
        const idx = cats.indexOf(r.key);
        if (idx !== -1) {
          const hidden = { ...(d.libraryHiddenNested || {}) };
          getAncestorCategories(cats, d.libraryIndents, idx).forEach(a => { hidden[a] = false; });
          next.libraryHiddenNested = hidden;
        }
      }
      return next;
    });
    if (r.kind === "note") goToWeek(weekOffsetFor(r.week));
    setHighlight({ id: (r.kind === "completed" ? "done-" : "") + r.id, n: Date.now() });
  };

  const toggleLibraryCollapse = (key) => {
    const cur = data.libraryCollapsed || {};
    const nowCollapsed = !cur[key];
    const newCollapsed = { ...cur, [key]: nowCollapsed };
    if (nowCollapsed) {
      const idx = libraryCategories.indexOf(key);
      if (idx !== -1) {
        getChildCategories(libraryCategories, data.libraryIndents, idx).forEach(child => { newCollapsed[child] = true; });
      }
    }
    persist({ ...data, libraryCollapsed: newCollapsed });
  };

  // ─── LIBRARY CATEGORY MANAGEMENT ───
  const handleManageLibraryCategories = ({ finalOrder, renames, deletions, additions, indents: newIndents }) => {
    const library = JSON.parse(JSON.stringify(data.library || {}));
    const newCollapsed = { ...(data.libraryCollapsed || {}) };
    Object.entries(renames).forEach(([oldName, newName]) => {
      if (library[oldName]) { library[newName] = library[oldName]; delete library[oldName]; }
      if (newCollapsed[oldName] !== undefined) { newCollapsed[newName] = newCollapsed[oldName]; delete newCollapsed[oldName]; }
    });
    deletions.forEach(cat => { delete library[cat]; delete newCollapsed[cat]; });
    additions.forEach(cat => { if (!library[cat]) library[cat] = []; });
    let newLibHidden = { ...(data.libraryHiddenNested || {}) };
    Object.entries(renames).forEach(([o, n]) => { newLibHidden = renameKeyIn(newLibHidden, o, n); });
    // ⌘K links that only work inside a category follow it when it's renamed
    const links = (data.links || []).map(l => (l.category && renames[l.category] ? { ...l, category: renames[l.category] } : l));
    persist({ ...data, library, libraryCategories: finalOrder, libraryCollapsed: newCollapsed, libraryHiddenNested: newLibHidden, libraryIndents: newIndents || {}, links });
    syncPanelsAfterCategoryChange("library", renames, deletions);
    setModal(null);
  };

  // Complete a to-do straight from the calendar day, without opening the modal.
  const completePlannedItem = (item) => {
    const safeTodos = JSON.parse(JSON.stringify(data.todos));
    const list = item._section === "priority" ? safeTodos.priority : safeTodos.flat;
    const existing = (list[item._subKey] || []).find(it => it.id === item.id);
    if (!existing) return;
    list[item._subKey] = list[item._subKey].filter(it => it.id !== item.id);
    const completedItem = {
      ...existing,
      checked: true,
      completedAt: Date.now(),
      completedWeek: viewingMonday,
      fromSection: item._section,
      fromKey: item._subKey,
    };
    // keeps plannedDay / plannedWeek so it stays on that calendar day, checked off
    persist({ ...data, todos: safeTodos, completed: [...data.completed, completedItem] });
  };

  // ─── OVERDUE ───
  // An open to-do planned for a day before today. Oldest first.
  const todayDateStr = dayToDateStr(getMondayStr(0), DAYS[(new Date().getDay() + 6) % 7]);
  const getOverdue = () => {
    const out = [];
    [...PRIORITIES, ...flatCategories].forEach(key => {
      const isPriority = PRIORITIES.includes(key);
      const list = isPriority ? (data.todos.priority[key] || []) : (data.todos.flat[key] || []);
      list.forEach(item => {
        if (!item.plannedDay || !item.plannedWeek) return;
        const due = dayToDateStr(item.plannedWeek, item.plannedDay);
        if (due < todayDateStr) out.push({ ...item, _section: isPriority ? "priority" : "flat", _subKey: key, _due: due });
      });
    });
    return out.sort((a, b) => a._due < b._due ? -1 : a._due > b._due ? 1 : 0);
  };
  const moveToToday = (section, subKey, itemId) => {
    persistUpdate(d => {
      const todos = { ...d.todos, [section]: { ...d.todos[section] } };
      todos[section][subKey] = (todos[section][subKey] || []).map(it => {
        if (it.id !== itemId) return it;
        const n = { ...it, plannedDay: DAYS[(new Date().getDay() + 6) % 7], plannedWeek: getMondayStr(0) };
        delete n.plannedOrder;
        return n;
      });
      return { ...d, todos };
    });
  };
  const overdueLabel = (due) => {
    const [y, m, dd] = due.split("-").map(Number);
    const [ty, tm, td] = todayDateStr.split("-").map(Number);
    const days = Math.round((new Date(ty, tm - 1, td) - new Date(y, m - 1, dd)) / 86400000);
    const dow = DAYS[(new Date(y, m - 1, dd).getDay() + 6) % 7];
    return `${dow} ${m}/${dd} · ${days === 1 ? "yesterday" : days + " days ago"}`;
  };

  // ─── DRAG & DROP (planned to-dos in calendar day) ───
  // Planned items for a day come from several different category arrays, so
  // ordering is stored per-item as `plannedOrder` and rewritten across all
  // affected categories on drop.
  const getPlannedForDay = (day, wkMonday) => {
    const monday = wkMonday || viewingMonday;
    const out = [];
    [...PRIORITIES, ...flatCategories].forEach(key => {
      const isPriority = PRIORITIES.includes(key);
      const list = isPriority ? (data.todos.priority[key] || []) : (data.todos.flat[key] || []);
      list.forEach(item => {
        if (item.plannedDay === day && item.plannedWeek === monday) {
          out.push({ ...item, _section: isPriority ? "priority" : "flat", _subKey: key });
        }
      });
    });
    // Checked-off items stay on their day (greyed); they keep their place
    (data.completed || []).forEach(item => {
      if (item.plannedDay === day && item.plannedWeek === monday) out.push({ ...item, _done: true, _subKey: item.fromKey });
    });
    // Items without an explicit order keep their natural position at the end,
    // so existing plans don't jump around before they're ever dragged.
    return out.sort((a, b) => {
      const ao = a.plannedOrder ?? Number.MAX_SAFE_INTEGER;
      const bo = b.plannedOrder ?? Number.MAX_SAFE_INTEGER;
      return ao - bo;
    });
  };

  // A to-do can be dragged within a day (reorder), onto another day cell
  // (reschedule), or straight from the to-do list onto a day (plan it).
  const planCellKey = (day, monday) => `${monday}|${day}`;
  // Remembers where the drag is hovering (and when), so the move can still be
  // made on release if a browser (Safari) skips the drop event.
  const setPlanTarget = (cell, idx, day, monday) => {
    const cur = planDropRef.current;
    if (cur && cur.cell === cell && cur.idx === idx) { cur.t = Date.now(); return; }   // avoid re-render churn mid-drag
    planDropRef.current = { cell, idx, day, monday, t: Date.now() };
    setPlanDropCell(cell);
    setPlanDropIdx(idx);
  };
  const clearPlanDrag = () => {
    planDragRef.current = null;
    planDropRef.current = null;
    setPlanDrag(null);
    setPlanDropCell(null);
    setPlanDropIdx(null);
  };
  const currentCalendarDrag = () => {
    if (planDragRef.current) return planDragRef.current;
    const li = dragItemRef.current;
    return li ? { itemId: li.itemId, section: li.section, subKey: li.subKey, fromList: true } : null;
  };

  const handlePlanDragStart = (e, day, monday, item) => {
    e.stopPropagation();
    const payload = { day, monday, itemId: item.id, section: item._section, subKey: item._subKey };
    planDragRef.current = payload;
    setPlanDrag(payload);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", item.id);
    e.currentTarget.style.opacity = "0.4";
  };
  const handlePlanDragEnd = (e) => {
    e.currentTarget.style.opacity = "1";
    const drag = planDragRef.current, tgt = planDropRef.current;
    if (drag && tgt && tgt.day && Date.now() - tgt.t < 350) commitPlanDrop(drag, tgt.day, tgt.monday, tgt.idx);
    else clearPlanDrag();
  };
  // idx === null means "end of the day's list"
  const handlePlanDragOver = (e, day, monday, idx) => {
    if (!currentCalendarDrag()) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setPlanTarget(planCellKey(day, monday), idx, day, monday);
  };
  const handlePlanDrop = (e, day, monday, insertIdx) => {
    const drag = currentCalendarDrag();
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    commitPlanDrop(drag, day, monday, insertIdx);
  };
  const commitPlanDrop = (drag, day, monday, insertIdx) => {
    persistUpdate(d => {
      const todos = JSON.parse(JSON.stringify(d.todos));
      const listOf = (section, key) => (section === "priority" ? todos.priority[key] : todos.flat[key]);
      const moving = (listOf(drag.section, drag.subKey) || []).find(x => x.id === drag.itemId);
      if (!moving) return d;
      // The target day's current sequence, in the same order the calendar shows it
      const seq = [];
      [...PRIORITIES, ...(d.flatCategories || Object.keys(todos.flat))].forEach(key => {
        const isP = PRIORITIES.includes(key);
        (listOf(isP ? "priority" : "flat", key) || []).forEach(it => {
          if (it.plannedDay === day && it.plannedWeek === monday) seq.push(it);
        });
      });
      seq.sort((a, b) => (a.plannedOrder ?? Number.MAX_SAFE_INTEGER) - (b.plannedOrder ?? Number.MAX_SAFE_INTEGER));
      let idx = insertIdx === null || insertIdx === undefined ? seq.length : insertIdx;
      const srcIdx = seq.indexOf(moving);
      if (srcIdx !== -1) { seq.splice(srcIdx, 1); if (srcIdx < idx) idx--; }
      idx = Math.max(0, Math.min(idx, seq.length));
      seq.splice(idx, 0, moving);
      moving.plannedDay = day;
      moving.plannedWeek = monday;
      seq.forEach((it, i) => { it.plannedOrder = i; });
      return { ...d, todos };
    });
    clearPlanDrag();
    if (drag.fromList) {
      dragItemRef.current = null;
      dropTargetRef.current = null;
      setDragItem(null);
      setDropTarget(null);
    }
  };

  // ─── DRAG & DROP (todos) ───
  const allMoveTargets = [...PRIORITIES, ...flatCategories];
  const inboxName = data.inboxName || "Inbox";

  // ─── KEYBOARD SHORTCUTS ───
  shortcutRef.current = (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target, tag = t && t.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
    if (showKeys) { if (e.key === "Escape" || e.key === "?") { e.preventDefault(); setShowKeys(false); } return; }
    if (modal || searchOpen || quickPick) return;
    const view = data.calendarView || "week";
    const step = (delta) => {
      if (isMobile) stepDay(mobileDayIndex, delta, setMobileDayIndex);
      else if (view === "day") stepDay(desktopDayIndex, delta, setDesktopDayIndex);
      else goToWeek(weekOffset + delta);
    };
    const actions = {
      "1": () => setActiveTab("todo"),
      "2": () => setActiveTab("notes"),
      "3": () => setActiveTab("library"),
      "d": () => { if (!isMobile) persist({ ...data, calendarView: NEXT_VIEW[view] || "week", hideCalendar: false }); },
      "ArrowLeft": () => step(-1),
      "ArrowRight": () => step(1),
      "t": () => setQuickPick({ kind: "todo" }),
      "n": () => setQuickPick({ kind: "note" }),
      "p": () => setQuickPick({ kind: "library" }),
      "c": () => setQuickPick({ kind: "event" }),
      "x": () => toggleAllCategories(),
      "h": () => persist({ ...data, hideCalendar: !data.hideCalendar }),
      "?": () => setShowKeys(true),
    };
    const act = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (act) { e.preventDefault(); act(); }
  };
  // X: fold every category in the current tab — or, if they're all folded, open them all
  const toggleAllCategories = () => {
    const tab = data.activeTab || "todo";
    if (tab === "todo") {
      const keys = ["weeklyTasks", "anytime", ...flatCategories];
      const anyOpen = keys.some(k => !data.collapsed[k]);
      const next = { ...data.collapsed };
      keys.forEach(k => { next[k] = anyOpen; });
      persist({ ...data, collapsed: next });
    } else if (tab === "notes" || tab === "library") {
      const field = tab === "notes" ? "noteCollapsed" : "libraryCollapsed";
      const cats = tab === "notes" ? noteCategories : libraryCategories;
      const cur = data[field] || {};
      const anyOpen = cats.some(c => !cur[c]);
      const next = { ...cur };
      cats.forEach(c => { next[c] = anyOpen; });
      persist({ ...data, [field]: next });
    }
  };
  const quickPickConfig = () => {
    if (!quickPick) return null;
    if (quickPick.kind === "event") {
      const view = data.calendarView || "week";
      const todayIdx = weekDates.findIndex(d => isToday(d));
      const focusIdx = isMobile ? mobileDayIndex : (view === "day" ? desktopDayIndex : (todayIdx !== -1 ? todayIdx : 0));
      return {
        title: "New event on…",
        initialSel: focusIdx,
        options: DAYS.map((day, i) => ({
          key: day, label: `${day} ${formatDate(weekDates[i])}`, day,
          strong: isToday(weekDates[i]), note: isToday(weekDates[i]) ? "today" : undefined,
        })),
        pick: (o) => { setQuickPick(null); setModal({ type: "addSchedule", day: o.day }); },
      };
    }
    if (quickPick.kind === "todo") return {
      title: "New to-do in…",
      options: [
        ...PRIORITIES.map(p => ({ key: "pri:" + p, label: `${inboxName} · ${p}`, section: "priority", subKey: p })),
        ...flatCategories.map(c => ({ key: "cat:" + c, label: c, section: "flat", subKey: c, indent: (data.categoryIndents || {})[c] || 0, color: getCatColor(c, flatCategories)?.text })),
      ],
      pick: (o) => { setQuickPick(null); setModal({ type: "addTodo", section: o.section, subKey: o.subKey }); },
    };
    const isNote = quickPick.kind === "note";
    const cats = isNote ? noteCategories : libraryCategories;
    return {
      title: isNote ? "New note in…" : "New Library page in…",
      options: cats.map(c => ({ key: c, label: c, category: c, indent: ((isNote ? data.noteIndents : data.libraryIndents) || {})[c] || 0, color: getNoteCatColor(c, cats)?.text })),
      pick: (o) => {
        setQuickPick(null);
        if (data.activeTab !== (isNote ? "notes" : "library")) setActiveTab(isNote ? "notes" : "library");
        setModal({ type: isNote ? "addNote" : "addLibrary", category: o.category });
      },
    };
  };

  // ─── CATEGORY RENAME / REORDER FROM THE MAIN LIST ───
  const renameKeyIn = (obj, o, n) => {
    if (!obj || !(o in obj)) return obj || {};
    const r = { ...obj };
    r[n] = r[o];
    delete r[o];
    return r;
  };
  const nameTaken = (list, o, n, reserved = []) =>
    list.some(c => c !== o && c.toLowerCase() === n.toLowerCase()) || reserved.some(r => r.toLowerCase() === n.toLowerCase());
  const renameTodoCategory = (o, n) => {
    if (nameTaken(flatCategories, o, n, [...PRIORITIES, inboxName])) return false;
    handleManageCategories({ finalOrder: flatCategories.map(c => (c === o ? n : c)), renames: { [o]: n }, deletions: [], additions: [], indents: renameKeyIn(data.categoryIndents, o, n) });
    return true;
  };
  const renameNoteCategory = (o, n) => {
    if (nameTaken(noteCategories, o, n)) return false;
    handleManageNoteCategories({ finalOrder: noteCategories.map(c => (c === o ? n : c)), renames: { [o]: n }, deletions: [], additions: [], indents: renameKeyIn(data.noteIndents, o, n) });
    return true;
  };
  const renameLibraryCategory = (o, n) => {
    if (nameTaken(libraryCategories, o, n)) return false;
    handleManageLibraryCategories({ finalOrder: libraryCategories.map(c => (c === o ? n : c)), renames: { [o]: n }, deletions: [], additions: [], indents: renameKeyIn(data.libraryIndents, o, n) });
    return true;
  };
  const renameInbox = (n) => {
    if (flatCategories.some(c => c.toLowerCase() === n.toLowerCase())) return false;
    persistUpdate(d => ({ ...d, inboxName: n }));
    return true;
  };

  const CAT_TABS = {
    todo: { key: "flatCategories", indents: "categoryIndents", list: () => flatCategories },
    note: { key: "noteCategories", indents: "noteIndents", list: () => noteCategories },
    library: { key: "libraryCategories", indents: "libraryIndents", list: () => libraryCategories },
  };
  // A category plus the subcategories nested under it move together
  const blockOf = (cats, indents, name) => {
    const i = cats.indexOf(name);
    if (i === -1) return [];
    const lvl = (indents || {})[name] || 0;
    let j = i + 1;
    while (j < cats.length && ((indents || {})[cats[j]] || 0) > lvl) j++;
    return cats.slice(i, j);
  };
  const reorderCategory = (tab, dragged, target, before) => persistUpdate(d => {
    const cfg = CAT_TABS[tab];
    const cats = d[cfg.key] || cfg.list();
    const ind = d[cfg.indents] || {};
    const block = blockOf(cats, ind, dragged);
    if (!block.length || block.includes(target)) return null;
    const rest = cats.filter(c => !block.includes(c));
    let idx;
    if (before) idx = rest.indexOf(target);
    else { const tb = blockOf(rest, ind, target); idx = rest.indexOf(tb[tb.length - 1]) + 1; }
    if (idx < 0) return null;
    rest.splice(idx, 0, ...block);
    return { ...d, [cfg.key]: rest };
  });
  const endCatDrag = () => { catDragRef.current = null; catDropRef.current = null; setCatDrop(null); };
  // Put on the category heading: drag it to move the category
  const catDragProps = (tab, cat) => (isMobile ? {} : {
    onPointerDown: e => {
      const a = document.activeElement;
      if (a && a.dataset && a.dataset.renameInput !== undefined && e.currentTarget.contains(a)) return;
      startPointerDrag(e, {
        label: cat,
        onStart: () => { catDragRef.current = { tab, cat }; setCatDrag({ tab, cat }); },
        onMove: (x, y) => {
          const el = document.elementFromPoint(x, y);
          const block = el && el.closest && el.closest("[data-cat-block]");
          if (!block || block.dataset.catTab !== tab) return;
          const over = block.dataset.catBlock;
          if (over === cat) { if (catDropRef.current) { catDropRef.current = null; setCatDrop(null); } return; }
          const r = block.getBoundingClientRect();
          const before = y < r.top + Math.min(r.height / 2, 60);
          const cur = catDropRef.current;
          if (!cur || cur.cat !== over || cur.before !== before) {
            catDropRef.current = { tab, cat: over, before };
            setCatDrop({ tab, cat: over, before });
          }
        },
        onDrop: () => {
          const tgt = catDropRef.current;
          if (tgt && tgt.cat !== cat) reorderCategory(tab, cat, tgt.cat, tgt.before);
        },
        onEnd: () => { endCatDrag(); setCatDrag(null); },
      });
    },
  });
  const catDragPropsOld = (tab, cat) => (isMobile ? {} : {
    draggable: true,
    onDragStart: e => {
      const a = document.activeElement;
      if (a && a.dataset && a.dataset.renameInput !== undefined && e.currentTarget.contains(a)) { e.preventDefault(); return; }
      e.stopPropagation();
      catDragRef.current = { tab, cat };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", cat);
    },
    onDragEnd: () => {
      // If the browser skipped the drop (Safari does when the page redraws under
      // the pointer), make the move from the last place the drag hovered.
      const dr = catDragRef.current, tgt = catDropRef.current;
      if (dr && tgt && tgt.tab === dr.tab && tgt.cat !== dr.cat && Date.now() - tgt.t < 350) reorderCategory(dr.tab, dr.cat, tgt.cat, tgt.before);
      endCatDrag();
    },
  });
  // Put on the whole category block: dropping another category above / below it
  const catDropProps = (tab, cat) => ({ "data-cat-block": cat, "data-cat-tab": tab,
    ...(catDrag && catDrag.tab === tab && catDrag.cat === cat ? { "data-cat-dragging": "" } : {}) });
  const catDropPropsOld = (tab, cat) => ({
    onDragOver: e => {
      const dr = catDragRef.current;
      if (!dr || dr.tab !== tab || dr.cat === cat) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      const r = e.currentTarget.getBoundingClientRect();
      const before = e.clientY < r.top + Math.min(r.height / 2, 60);
      const cur = catDropRef.current;
      if (!cur || cur.tab !== tab || cur.cat !== cat || cur.before !== before) {
        catDropRef.current = { tab, cat, before, t: Date.now() };
        setCatDrop({ tab, cat, before });
      } else cur.t = Date.now();
    },
    onDrop: e => {
      const dr = catDragRef.current, tgt = catDropRef.current;
      if (!dr || !tgt || dr.tab !== tab) return;
      e.preventDefault();
      e.stopPropagation();
      reorderCategory(tab, dr.cat, tgt.cat, tgt.before);
      endCatDrag();
    },
  });
  const catDropLine = (tab, cat) => (catDrop && catDrop.tab === tab && catDrop.cat === cat ? (
    <div style={{ position: "absolute", left: 0, right: 0, [catDrop.before ? "top" : "bottom"]: -7, height: 3, background: "#185FA5", borderRadius: 2, pointerEvents: "none", zIndex: 2 }} />
  ) : null);

  const toggleLater = (cat) => persistUpdate(d => ({ ...d, laterOpen: { ...(d.laterOpen || {}), [cat]: !(d.laterOpen || {})[cat] } }));

  const handleDragStart = (e, section, subKey, itemId) => {
    const payload = { section, subKey, itemId };
    dragItemRef.current = payload;
    setDragItem(payload);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", itemId);
    e.currentTarget.style.opacity = "0.4";
  };
  const handleDragEnd = (e) => {
    e.currentTarget.style.opacity = "1";
    dragItemRef.current = null;
    setDragItem(null);
    setDropTarget(null);
  };
  // Only update state when the drop target actually changes — prevents
  // re-render churn that can cancel the drop mid-drag.
  // zone: "main" (the list) or "later" (the category's Later folder).
  // insertIndex is a position in the category's full stored list.
  const handleDragOver = (e, section, subKey, insertIndex, zone = "main") => {
    if (catDragRef.current) return;   // a category is being dragged, not an item
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    const cur = dropTargetRef.current;
    if (!cur || cur.section !== section || cur.subKey !== subKey || cur.insertIndex !== insertIndex || cur.zone !== zone) {
      dropTargetRef.current = { section, subKey, insertIndex, zone };
      setDropTarget({ section, subKey, insertIndex, zone });
    }
  };
  const handleDrop = (e, targetSection, targetSubKey, insertIndex, zone = "main") => {
    if (catDragRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const drag = dragItemRef.current || dragItem;
    if (!drag) return;
    const { section: srcSection, subKey: srcSubKey, itemId } = drag;
    const newTodos = JSON.parse(JSON.stringify(data.todos));
    const srcList = srcSection === "priority" ? newTodos.priority[srcSubKey] : newTodos.flat[srcSubKey];
    if (!srcList) return;
    const srcIdx = srcList.findIndex(it => it.id === itemId);
    if (srcIdx === -1) return;
    const [item] = srcList.splice(srcIdx, 1);
    const targetList = targetSection === "priority" ? newTodos.priority[targetSubKey] : newTodos.flat[targetSubKey];
    if (!targetList) return;
    let idx = insertIndex === undefined || insertIndex === null ? targetList.length : insertIndex;
    if (srcSection === targetSection && srcSubKey === targetSubKey && srcIdx < idx) idx--;
    if (idx < 0) idx = 0;
    if (idx > targetList.length) idx = targetList.length;
    if (targetSection === "flat" && zone === "later") item.later = true; else delete item.later;
    targetList.splice(idx, 0, item);
    persist({ ...data, todos: newTodos });
    dragItemRef.current = null;
    dropTargetRef.current = null;
    setDragItem(null);
    setDropTarget(null);
  };
  const isDropHere = (section, subKey, index, zone = "main") => dropTarget && dropTarget.section === section && dropTarget.subKey === subKey && dropTarget.insertIndex === index && (dropTarget.zone || "main") === zone;
  const isDropInSection = (section, subKey, zone) => dropTarget && dropTarget.section === section && dropTarget.subKey === subKey && (!zone || (dropTarget.zone || "main") === zone);
  const dropIndicator = <div style={{ height: 2, background: "#85B7EB", borderRadius: 1, margin: "1px 8px" }} />;

  // Badge shown next to a to-do that's been planned onto a calendar day.  // Items planned for a different week are dimmed and show the date, so a
  // stale plan from a past week is obvious rather than invisible.
  const plannedBadge = (item) => {
    if (!item.plannedDay) return null;
    const sameWeek = item.plannedWeek === viewingMonday;
    const dateLabel = item.plannedWeek ? dayToDateStr(item.plannedWeek, item.plannedDay).slice(5).replace("-", "/") : "";
    return (
      <span style={{
        fontSize: 12,
        color: sameWeek ? "#3B6D11" : "#999996",
        background: sameWeek ? "#EAF3DE" : "#f2f1ee",
        padding: "1px 5px", borderRadius: 4, marginLeft: 4, whiteSpace: "nowrap",
      }}>→ {item.plannedDay}{sameWeek ? "" : ` ${dateLabel}`}</span>
    );
  };

  const priorityColors = {
    "Very High": { bg: "#FCEBEB", text: "#A32D2D", border: "#F09595" },
    High: { bg: "#FAEEDA", text: "#854F0B", border: "#FAC775" },
    Med: { bg: "#FFFDFA", text: "#666663", border: "#DDD7CC" },
    Low: { bg: "#FFFDFA", text: "#999996", border: "#DDD7CC" },
  };

  // ─── RENDER ────────────────────────────────────────────────────

  // Helper to render a single day's events (shared between mobile and desktop)
  // `opts.weekMonday` / `opts.weekOffset` let this render a day belonging to a
  // different week than the one being viewed — needed for the spotlight view's
  // flanking days when the focused day sits at a week boundary.
  const renderDayEvents = (day, date, opts = {}) => {
    const { compact } = opts;
    const wkMonday = opts.weekMonday || viewingMonday;
    const wkOffset = opts.weekOffset !== undefined ? opts.weekOffset : weekOffset;
    const today = isToday(date);

    // Helper: check if event has ended before this week
    const isEventEnded = (item) => {
      if (!item.endDate) return false;
      return wkMonday > item.endDate;
    };

    // 1. Get this day's own events, filtered for visibility
    const ownItems = (data.schedule[day] || []).filter(item => {
      if (isEventEnded(item)) return false;
      if (item.recurrence === "weekly") return true;
      if (item.recurrence === "biweekly") return isBiweeklyVisible(item.anchorDate, wkOffset);
      if (item.recurrence === "none") { if (!item.eventDate) return wkOffset === 0; return item.eventDate === wkMonday; }
      return true;
    });

    // 2. Exclude events that have a day override moving them AWAY from this day
    const stayingItems = ownItems.filter(item => {
      const ovr = item.weekOverrides?.[wkMonday];
      if (ovr && ovr.day && ovr.day !== day) return false;
      return true;
    });

    // 3. Gather events from OTHER days that have a day override moving them TO this day
    const movedInItems = [];
    DAYS.forEach(otherDay => {
      if (otherDay === day) return;
      (data.schedule[otherDay] || []).forEach(item => {
        if (isEventEnded(item)) return;
        if (item.recurrence === "none") return;
        if (item.recurrence === "biweekly" && !isBiweeklyVisible(item.anchorDate, wkOffset)) return;
        const ovr = item.weekOverrides?.[wkMonday];
        if (ovr && ovr.day === day) {
          movedInItems.push({ ...item, _sourceDay: otherDay });
        }
      });
    });

    // 4. Combine and apply effective overrides, then sort
    const allItems = [...stayingItems, ...movedInItems];
    const items = sortByTime(allItems.map(it => {
      const override = it.weekOverrides?.[wkMonday];
      return override ? { ...it, ...override } : it;
    }));
    const isItemSkipped = (item) => item.skipDates && item.skipDates.includes(wkMonday);
    // Day view: events a step larger than the day's to-dos so they stand out
    const fontSize = compact ? 13 : 18;
    const timeFontSize = compact ? 13 : 18;
    return (
      <div key={day}
        onDragOver={e => handlePlanDragOver(e, day, wkMonday, null)}
        onDrop={e => handlePlanDrop(e, day, wkMonday, null)}
        style={{
        background: today ? TODAY_BG : "#FFFDFA", borderRadius: "8px",
        padding: compact ? "8px 10px" : "12px 16px",
        border: today ? `1.5px solid ${TODAY_BORDER}` : "0.5px solid #DDD7CC",
        boxShadow: today ? "0 2px 10px rgba(140,90,20,0.14)" : "none",
        minHeight: compact ? 90 : 60,
        overflow: "hidden",
        outline: planDropCell === planCellKey(day, wkMonday) && !(planDrag && planCellKey(planDrag.day, planDrag.monday) === planDropCell)
          ? "2px dashed #378ADD" : "2px dashed transparent",
        outlineOffset: -2,
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: compact ? 6 : 8 }}>
          <div>
            <span style={{ fontSize: 16, fontWeight: today ? 700 : 600, color: today ? TODAY_ACCENT : "#2B2B2B" }}>{day}</span>
            <span style={{ fontSize: 12, fontWeight: today ? 600 : 400, color: today ? TODAY_ACCENT : "#999996", marginLeft: 5 }}>{formatDate(date)}</span>
            {today && !compact && <span style={{ fontSize: 11, fontWeight: 600, color: TODAY_ACCENT, background: "#F5DDB4", borderRadius: 10, padding: "1px 7px", marginLeft: 8, letterSpacing: 0.3, verticalAlign: 2 }}>TODAY</span>}
          </div>
          <button onClick={() => setModal({ type: "addSchedule", day })} style={{ fontSize: 16, lineHeight: 1, padding: "0 4px", border: "none", background: "transparent", color: today ? TODAY_ACCENT : "#999996", cursor: "pointer" }} title="Add event">+</button>
        </div>
        {items.length === 0 && !compact && (
          <div style={{ fontSize: 13, color: "#999996", fontStyle: "italic", padding: "4px 0" }}>no events</div>
        )}
        {items.map(item => {
          const skipped = isItemSkipped(item);
          const hasOvr = item.weekOverrides?.[wkMonday];
          const catColor = EVENT_CAT_COLORS[item.category] || EVENT_CAT_COLORS.Personal;
          const sourceDay = item._sourceDay || day;
          const isAllDay = !item.time;
          // The fixed time gutter only pays for itself when there's horizontal
          // room — in the 7-column week view the time stays inline.
          const useGutter = !compact && !isAllDay;
          return (
            <div key={item.id} onClick={() => setModal({ type: "editSchedule", day: sourceDay, displayDay: day, item })} style={{
              display: useGutter ? "flex" : "block",
              alignItems: useGutter ? "baseline" : undefined,
              gap: useGutter ? 6 : undefined,
              fontSize, lineHeight: 1.5, marginBottom: compact ? 4 : 6, cursor: "pointer",
              opacity: skipped ? 0.5 : 1, textDecoration: skipped ? "line-through" : "none",
              borderRadius: isAllDay ? 6 : 4,
              padding: compact ? (isAllDay ? "3px 6px" : "2px 4px") : (isAllDay ? "5px 10px" : "4px 8px"),
              margin: "0 -4px",
              background: isAllDay && !skipped ? (catColor.light || "#f2f1ee") : "transparent",
              border: isAllDay && !skipped ? `0.5px solid ${catColor.text}22` : "none",
            }}
              onMouseEnter={e => { if (!isAllDay) e.currentTarget.style.background = "#f2f1ee"; else e.currentTarget.style.opacity = "0.85"; }}
              onMouseLeave={e => { if (!isAllDay) e.currentTarget.style.background = "transparent"; else e.currentTarget.style.opacity = skipped ? "0.5" : "1"; }}>
              {useGutter ? (
                <>
                  <span style={{
                    color: skipped ? "#999996" : "#2B2B2B", fontSize: timeFontSize, fontWeight: 700,
                    flex: "0 0 74px", width: 74,
                    textAlign: "right", whiteSpace: "nowrap",
                    overflow: "hidden", textOverflow: "ellipsis",
                  }} title={item.endTime ? `${item.time}–${item.endTime}` : item.time}>
                    {item.time}
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Linkify style={{ fontWeight: item.bold ? 700 : 400, color: skipped ? "#999996" : catColor.text }}>{item.text}</Linkify>
                    <RecurrenceTag recurrence={item.recurrence} />
                    {hasOvr && !skipped && <span style={{ fontSize: 12, color: "#999996", marginLeft: 3 }}>✎</span>}
                    {item.endTime && <span style={{ fontSize: 12, color: "#999996", marginLeft: 5 }}>till {item.endTime}</span>}
                    {item.notes && !skipped && (
                      <div style={{ fontSize: 12, color: "#999996", marginTop: 2 }}>
                        <Linkify style={{ color: "#185FA5" }}>{item.notes}</Linkify>
                      </div>
                    )}
                  </span>
                </>
              ) : (
                <>
                  {item.time && <><span style={{ color: skipped ? "#999996" : "#2B2B2B", fontSize: timeFontSize, fontWeight: 700 }}>{item.time}{item.endTime ? `–${item.endTime}` : ""}</span>{" "}</>}
                  {compact
                    ? <span style={{ fontWeight: item.bold ? 700 : 400, color: skipped ? "#999996" : catColor.text }}>{item.text}</span>
                    : <Linkify style={{ fontWeight: item.bold ? 700 : 400, color: skipped ? "#999996" : catColor.text }}>{item.text}</Linkify>
                  }
                  <RecurrenceTag recurrence={item.recurrence} />
                  {hasOvr && !skipped && <span style={{ fontSize: 12, color: "#999996", marginLeft: 3 }}>✎</span>}
                  {item.notes && !compact && !skipped && (
                    <div style={{ fontSize: 12, color: "#999996", marginTop: 2 }}>
                      <Linkify style={{ color: "#185FA5" }}>{item.notes}</Linkify>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
        {/* Planned todos for this day */}
        {(() => {
          const plannedItems = getPlannedForDay(day, wkMonday);
          const liveCount = plannedItems.filter(it => !it._done).length;
          const isDropCell = planDropCell === planCellKey(day, wkMonday);
          if (plannedItems.length === 0 && !isDropCell) return null;
          const dropIdx = isDropCell ? (planDropIdx ?? liveCount) : -1;
          let live = 0, drawn = false;
          const planIndicator = <div style={{ height: 2, background: "#85B7EB", borderRadius: 1, margin: "1px 4px" }} />;
          return (
            <>
              <div style={{
                // Subtle inset panel distinguishes the to-do zone from the
                // timed-events zone above. Uses a translucent wash so it works
                // over both the normal cell and today's blue cell.
                background: today ? TODAY_TASKS_BG : "rgba(150,105,40,0.055)",
                borderTop: `1px solid ${today ? TODAY_TASKS_LINE : "rgba(150,105,40,0.14)"}`,
                borderRadius: "0 0 6px 6px",
                margin: compact ? "6px -10px -8px" : "10px -16px -12px",
                padding: compact ? "5px 10px 7px" : "8px 16px 10px",
              }}>
              {plannedItems.map((item) => {
                const idx = live;                       // position among open items
                if (!item._done) live++;
                const showLine = dropIdx === idx && !drawn;
                if (showLine) drawn = true;
                const todoColor = item._done ? "#999996"
                  : (item.color ? TODO_COLORS.find(c => c.name === item.color)?.color || "#2B2B2B" : "#2B2B2B");
                // Category tint: flat categories use their own palette color,
                // priority levels use their priority color.
                const srcColor = item._section === "priority"
                  ? (priorityColors[item._subKey]?.text || "#999996")
                  : getCatColor(item._subKey, flatCategories).text;
                return (
                  <div key={item.id} data-planned={item.text} data-done={item._done ? "1" : "0"}>
                    {showLine && planIndicator}
                    <div
                      draggable={!item._done}
                      onDragStart={e => handlePlanDragStart(e, day, wkMonday, item)}
                      onDragEnd={handlePlanDragEnd}
                      onDragOver={e => handlePlanDragOver(e, day, wkMonday, idx)}
                      onDrop={e => handlePlanDrop(e, day, wkMonday, idx)}
                      title={item._done ? "Done — uncheck to bring it back" : "Drag to reorder, or onto another day to reschedule"}
                      style={{
                        display: "flex", alignItems: "flex-start", gap: compact ? 5 : 7,
                        fontSize: compact ? 13 : 15, lineHeight: 1.5, color: todoColor,
                        padding: compact ? "2px 4px" : "3px 8px", margin: "0 -4px",
                        cursor: item._done ? "default" : "grab", borderRadius: 4,
                        fontStyle: item._done ? "italic" : "normal",
                        fontWeight: 400,
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = "rgba(0,0,0,0.05)"}
                      onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                    >
                      <input
                        type="checkbox"
                        checked={!!item._done}
                        onChange={() => (item._done ? uncheckCompleted(item.id) : completePlannedItem(item))}
                        onClick={e => e.stopPropagation()}
                        title="Mark completed"
                        style={{
                          cursor: "pointer", flexShrink: 0,
                          marginTop: compact ? 2 : 3,
                          width: compact ? 9 : 11, height: compact ? 9 : 11,
                          accentColor: "#3B6D11",
                        }}
                      />
                      <span
                        onClick={() => { if (!item._done) setModal({ type: "editTodo", section: item._section, subKey: item._subKey, item: { ...item, _moveTarget: "" } }); }}
                        style={{ flex: 1, minWidth: 0, cursor: item._done ? "default" : "pointer" }}
                      >
                        {item.text}
                        <span style={{
                          fontSize: 12, color: srcColor, opacity: 0.75,
                          marginLeft: 4, fontStyle: "normal", whiteSpace: "nowrap",
                        }}>({item._subKey})</span>
                      </span>
                    </div>
                  </div>
                );
              })}
              {/* line at the very end (after the last open item) */}
              {isDropCell && !drawn && dropIdx === liveCount && planIndicator}
              {isDropCell && (
                <div style={{ height: 12 }}
                  onDragOver={e => handlePlanDragOver(e, day, wkMonday, liveCount)}
                  onDrop={e => handlePlanDrop(e, day, wkMonday, liveCount)} />
              )}
              </div>
            </>
          );
        })()}
      </div>
    );
  };

  const mobileDayNav = (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: 8 }}>
      <button onClick={() => stepDay(mobileDayIndex, -1, setMobileDayIndex)} style={{ fontSize: 20, padding: "2px 10px", border: "none", background: "transparent", color: "#666663", cursor: "pointer", fontWeight: 700 }}>&#8592;</button>
      <span style={{ fontSize: 16, fontWeight: 600, color: "#2B2B2B", minWidth: 100, textAlign: "center" }}>
        {DAYS[mobileDayIndex]} {formatDate(weekDates[mobileDayIndex])}
      </span>
      <button onClick={() => stepDay(mobileDayIndex, 1, setMobileDayIndex)} style={{ fontSize: 20, padding: "2px 10px", border: "none", background: "transparent", color: "#666663", cursor: "pointer", fontWeight: 700 }}>&#8594;</button>
    </div>
  );

  return (
    <div style={{
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
      // Width is governed by <main> in page.js; the calendar grid fills it.
      // Individual tab sections below apply their own caps where line length matters.
      width: "100%",
      padding: isMobile ? "0.25rem 0 2rem" : "0.5rem 0 2rem",
      boxSizing: "border-box",
    }}>

      {/* ═══ WEEKLY SCHEDULE ═══ */}
      <div style={{ marginBottom: "1.5rem", paddingBottom: "1.5rem", borderBottom: "1.5px solid #DDD7CC" }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: data.hideCalendar ? 0 : 10, gap: 6 }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%", gap: 8 }}>
            <div data-cal-title style={{ fontSize: 22, fontWeight: 600, color: "#2B2B2B", textTransform: "uppercase", letterSpacing: "0.14em" }}>
              Calendar
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, flexWrap: "wrap" }}>
              <button onClick={() => persist({ ...data, hideCalendar: !data.hideCalendar })} style={{
                fontSize: 12, padding: "3px 8px", background: "transparent", color: "#999996", borderColor: TOOL_BORDER, cursor: "pointer",
              }}
                onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; e.currentTarget.style.color = "#666663"; }}
                onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#999996"; }}
              >{data.hideCalendar ? "Show" : "Hide"}</button>
              <button onClick={() => setSearchOpen(true)} title="Search (⌘K or /)" style={{
                fontSize: 12, padding: "3px 8px", background: "transparent", color: "#999996", borderColor: TOOL_BORDER, cursor: "pointer",
              }}
                onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; e.currentTarget.style.color = "#666663"; }}
                onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#999996"; }}
              >⌕ Search</button>
              {!isMobile && !data.hideCalendar && (
                <div data-cal-views title="Calendar view (D cycles)" style={{ display: "inline-flex", border: `1px solid ${TOOL_BORDER}`, borderRadius: 6, overflow: "hidden" }}>
                  {CAL_VIEWS.map((v, i) => {
                    const on = (data.calendarView || "week") === v.key;
                    return (
                      <button key={v.key} data-cal-view={v.key} data-on={on ? "1" : "0"} onClick={() => persist({ ...data, calendarView: v.key })} style={{
                        fontSize: 12, padding: "3px 9px", border: "none", borderRadius: 0,
                        borderLeft: i ? `1px solid ${TOOL_BORDER}` : "none",
                        background: on ? "#F1EDE6" : "transparent", color: on ? "#2B2B2B" : "#999996",
                        fontWeight: on ? 600 : 400, cursor: "pointer",
                      }}
                        onMouseEnter={e => { if (!on) e.currentTarget.style.color = "#666663"; }}
                        onMouseLeave={e => { if (!on) e.currentTarget.style.color = "#999996"; }}
                      >{v.label}</button>
                    );
                  })}
                </div>
              )}
              <button onClick={() => document.getElementById("ics-file-input")?.click()} style={{
                fontSize: 12, padding: "3px 8px", background: "transparent", color: "#999996", borderColor: TOOL_BORDER, cursor: "pointer",
              }}
                onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; e.currentTarget.style.color = "#666663"; }}
                onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#999996"; }}
              >Import .ics</button>
              <input id="ics-file-input" type="file" accept=".ics,.ical" style={{ display: "none" }}
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = (ev) => {
                    const parsed = parseIcsFile(ev.target.result);
                    if (parsed.length > 0) {
                      setModal({ type: "importIcs", events: parsed });
                    } else {
                      alert("No events found in this file.");
                    }
                  };
                  reader.readAsText(file);
                  e.target.value = "";
                }}
              />
              <button onClick={() => {
                const exportData = {
                  _schema: "Weekly Planner Data Export. Structure: 'schedule' contains events by day (Mon-Sun) with time, text, category (Client/Class/Personal), recurrence (none/weekly/biweekly), notes, skipDates, weekOverrides, endDate. 'todos.priority' is the Inbox, with items by priority level (High/Low). Flat to-do items with later:true are parked in that category's Later folder. 'todos.flat' has items by custom category. 'completed' tracks done items with timestamps and source category. 'notes' contains weekly journal entries keyed by Monday date then category. 'library' contains permanent notes keyed by category. 'weeklyTaskChecks' tracks weekly task completion. 'manualWeeklyTasks' are user-added recurring tasks. 'flatCategories'/'noteCategories'/'libraryCategories' define category order. 'categoryIndents' controls visual hierarchy of todo categories. Events with weekOverrides have single-week changes including day moves.",
                  _exportedAt: new Date().toISOString(),
                  ...data,
                };
                const json = JSON.stringify(exportData, null, 2);
                const blob = new Blob([json], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                const dateStr = new Date().toISOString().slice(0, 10);
                a.download = `planner-backup-${dateStr}.json`;
                a.click();
                URL.revokeObjectURL(url);
              }} style={{
                fontSize: 12, padding: "3px 8px", background: "transparent", color: "#999996", borderColor: TOOL_BORDER, cursor: "pointer",
              }}
                onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; e.currentTarget.style.color = "#666663"; }}
                onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#999996"; }}
              >Export</button>
              {!isMobile && (
                <button onClick={() => setShowKeys(true)} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" style={{
                  fontSize: 12, padding: "3px 8px", background: "transparent", color: "#999996", borderColor: TOOL_BORDER, cursor: "pointer",
                }}
                  onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; e.currentTarget.style.color = "#666663"; }}
                  onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#999996"; }}
                >?</button>
              )}
            </div>
          </div>
          {/* Week navigation */}
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button onClick={() => goToWeek(weekOffset - 1)} style={{ fontSize: 18, padding: "2px 8px", border: "none", background: "transparent", color: "#666663", cursor: "pointer", fontWeight: 700 }}>&#8592;</button>
            {weekOffset !== 0 && (
              <button onClick={() => goToWeek(0)} style={{ fontSize: 12, padding: "3px 8px", background: "#E6F1FB", color: "#185FA5", borderColor: "#85B7EB" }}>This week</button>
            )}
            <span style={{ fontSize: 16, fontWeight: 600, color: "#2B2B2B", minWidth: 130, textAlign: "center" }}>
              {formatDate(weekDates[0])} – {formatDate(weekDates[6])}
              {weekOffset !== 0 && <span style={{ fontSize: 12, fontWeight: 400, color: "#999996", marginLeft: 4 }}>({weekOffset > 0 ? "+" : ""}{weekOffset}w)</span>}
            </span>
            <button onClick={() => goToWeek(weekOffset + 1)} style={{ fontSize: 18, padding: "2px 8px", border: "none", background: "transparent", color: "#666663", cursor: "pointer", fontWeight: 700 }}>&#8594;</button>
          </div>
          {/* Mobile day navigation */}
          {isMobile && !data.hideCalendar && mobileDayNav}
        </div>
        {/* Desktop: 7-column grid (week view) */}
        {!data.hideCalendar && !isMobile && (data.calendarView || "week") === "week" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6 }}>
            {DAYS.map((day, i) => renderDayEvents(day, weekDates[i], { compact: true }))}
          </div>
        )}
        {/* Desktop: Mon–Fri (weekend left out, so each day gets more room) */}
        {!data.hideCalendar && !isMobile && data.calendarView === "workweek" && (
          <div data-workweek style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8 }}>
            {DAYS.slice(0, 5).map((day, i) => renderDayEvents(day, weekDates[i], { compact: true }))}
          </div>
        )}
        {/* Desktop: spotlight day view */}
        {!data.hideCalendar && !isMobile && (data.calendarView || "week") === "day" && (() => {
          // Neighbours may fall in an adjacent week — compute their real week
          // context so a Monday shows the previous Sunday, not this week's.
          const neighbour = (delta) => {
            const rawIdx = desktopDayIndex + delta;
            const wrapped = rawIdx < 0 || rawIdx > 6;
            const dayIdx = (rawIdx + 7) % 7;
            const offset = weekOffset + (rawIdx < 0 ? -1 : rawIdx > 6 ? 1 : 0);
            return {
              day: DAYS[dayIdx],
              date: getWeekDates(offset)[dayIdx],
              weekMonday: getMondayStr(offset),
              weekOffset: offset,
              wrapped,
              dayIdx,
            };
          };
          const prev = neighbour(-1);
          const next = neighbour(1);
          const goTo = (n) => { setWeekOffset(n.weekOffset); setDesktopDayIndex(n.dayIdx); };
          return (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: 10 }}>
              <button onClick={() => goTo(prev)} style={{ fontSize: 20, padding: "2px 10px", border: "none", background: "transparent", color: "#666663", cursor: "pointer", fontWeight: 700 }}>&#8592;</button>
              <span style={{ fontSize: 16, fontWeight: 600, color: "#2B2B2B", minWidth: 100, textAlign: "center" }}>
                {DAYS[desktopDayIndex]} {formatDate(weekDates[desktopDayIndex])}
              </span>
              <button onClick={() => goTo(next)} style={{ fontSize: 20, padding: "2px 10px", border: "none", background: "transparent", color: "#666663", cursor: "pointer", fontWeight: 700 }}>&#8594;</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 3fr 1fr", gap: 8, alignItems: "start" }}>
              <div style={{ opacity: 0.5, cursor: "pointer", transition: "opacity 0.15s" }}
                onClick={() => goTo(prev)}
                onMouseEnter={e => e.currentTarget.style.opacity = "0.75"}
                onMouseLeave={e => e.currentTarget.style.opacity = "0.5"}
              >
                {renderDayEvents(prev.day, prev.date, { compact: true, weekMonday: prev.weekMonday, weekOffset: prev.weekOffset })}
              </div>
              <div>
                {renderDayEvents(DAYS[desktopDayIndex], weekDates[desktopDayIndex], { compact: false })}
              </div>
              <div style={{ opacity: 0.5, cursor: "pointer", transition: "opacity 0.15s" }}
                onClick={() => goTo(next)}
                onMouseEnter={e => e.currentTarget.style.opacity = "0.75"}
                onMouseLeave={e => e.currentTarget.style.opacity = "0.5"}
              >
                {renderDayEvents(next.day, next.date, { compact: true, weekMonday: next.weekMonday, weekOffset: next.weekOffset })}
              </div>
            </div>
          </div>
          );
        })()}
        {/* Mobile: single day view */}
        {!data.hideCalendar && isMobile && (
          renderDayEvents(DAYS[mobileDayIndex], weekDates[mobileDayIndex], { compact: false })
        )}
      </div>

      <style>{HEAD_CSS}</style>
      {/* ═══ TAB SWITCHER + that tab's tools ═══ */}
      <div data-tabrow style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px 16px", flexWrap: "wrap", marginBottom: 18 }}>
        <div style={{ display: "flex", gap: 4, background: "#F1EDE6", padding: 3, borderRadius: 10 }}>
          {[
            { key: "todo", label: "To-Do" },
            { key: "notes", label: "Notes" },
            { key: "library", label: "Library" },
            { key: "links", label: "Links" },
          ].map(tab => {
            const on = activeTab === tab.key;
            return (
              <button key={tab.key} data-tab-active={on ? "1" : "0"} onClick={() => setActiveTab(tab.key)}
                title={{ todo: "To-Do (1)", notes: "Notes (2)", library: "Library (3)" }[tab.key] || tab.label} style={{
                fontSize: 16, fontWeight: on ? 600 : 500,
                padding: isMobile ? "6px 10px" : "6px 18px",
                background: on ? "#FFFDFA" : "transparent",
                color: on ? "#2B2B2B" : "#8A8680",
                border: "none", borderRadius: 8,
                boxShadow: on ? "0 1px 3px rgba(60,40,10,0.12)" : "none",
                cursor: "pointer",
                transition: "background 0.15s, color 0.15s",
              }}
                onMouseEnter={e => { if (!on) e.currentTarget.style.color = "#2B2B2B"; }}
                onMouseLeave={e => { if (!on) e.currentTarget.style.color = "#8A8680"; }}
              >{tab.label}</button>
            );
          })}
        </div>
        <div data-tab-tools style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {activeTab === "todo" && (
            <>
            <button onClick={() => setModal({ type: "manageCategories" })} style={{
              fontSize: 12, padding: "3px 8px", background: "transparent", color: "#999996", borderColor: TOOL_BORDER, cursor: "pointer",
            }}
              onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; e.currentTarget.style.color = "#666663"; }}
              onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#999996"; }}
            >&#9881; Categories</button>
            {(() => {
              const weekCompleted = data.completed.filter(it => it.completedWeek === viewingMonday || (!it.completedWeek && viewingMonday === getMondayStr(0)));
              return (
                <button onClick={() => persist({ ...data, showCompleted: !data.showCompleted })} style={{
                  fontSize: 12, padding: "3px 8px",
                  background: data.showCompleted ? "#EAF3DE" : "transparent",
                  color: data.showCompleted ? "#3B6D11" : "#999996",
                  borderColor: data.showCompleted ? "#A9CC7A" : TOOL_BORDER,
                }}>Done this week ({weekCompleted.length})</button>
              );
            })()}
            {(() => {
              const n = getOverdue().length;
              const on = data.showOverdue;
              return (
                <button data-overdue-toggle onClick={() => persist({ ...data, showOverdue: !on })} style={{
                  fontSize: 12, padding: "3px 8px",
                  background: on ? "#FCEBEB" : "transparent",
                  color: on || n > 0 ? "#A32D2D" : "#999996",
                  borderColor: on ? "#F09595" : TOOL_BORDER,
                }}>Overdue ({n})</button>
              );
            })()}
            <button onClick={() => persist({ ...data, showAllCompleted: !data.showAllCompleted })} style={{
              fontSize: 12, padding: "3px 8px",
              background: data.showAllCompleted ? "#EAF3DE" : "transparent",
              color: data.showAllCompleted ? "#3B6D11" : "#999996",
              borderColor: data.showAllCompleted ? "#A9CC7A" : TOOL_BORDER,
            }}>All completed ({data.completed.length})</button>
            </>
          )}
          {activeTab === "notes" && (
            <>
            <button onClick={() => setModal({ type: "manageNoteCategories" })} style={{
              fontSize: 12, padding: "3px 8px", background: "transparent", color: "#999996", borderColor: TOOL_BORDER, cursor: "pointer",
            }}
              onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; e.currentTarget.style.color = "#666663"; }}
              onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#999996"; }}
            >&#9881; Categories</button>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button onClick={() => goToWeek(weekOffset - 1)} style={{ fontSize: 18, padding: "2px 6px", border: "none", background: "transparent", color: "#666663", cursor: "pointer", fontWeight: 700 }}>&#8592;</button>
              {weekOffset !== 0 && (
                <button onClick={() => goToWeek(0)} style={{ fontSize: 12, padding: "3px 8px", background: "#E6F1FB", color: "#185FA5", borderColor: "#85B7EB" }}>This week</button>
              )}
              <span style={{ fontSize: 14, fontWeight: 600, color: "#2B2B2B" }}>
                {formatDate(weekDates[0])} – {formatDate(weekDates[6])}
                {weekOffset !== 0 && <span style={{ fontSize: 12, fontWeight: 400, color: "#999996", marginLeft: 4 }}>({weekOffset > 0 ? "+" : ""}{weekOffset}w)</span>}
              </span>
              <button onClick={() => goToWeek(weekOffset + 1)} style={{ fontSize: 18, padding: "2px 6px", border: "none", background: "transparent", color: "#666663", cursor: "pointer", fontWeight: 700 }}>&#8594;</button>
            </div>
            </>
          )}
          {activeTab === "library" && (
            <>
            <button onClick={() => setModal({ type: "manageLibraryCategories" })} style={{
              fontSize: 12, padding: "3px 8px", background: "transparent", color: "#999996", borderColor: TOOL_BORDER, cursor: "pointer",
            }}
              onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; e.currentTarget.style.color = "#666663"; }}
              onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#999996"; }}
            >&#9881; Categories</button>
            </>
          )}
        </div>
      </div>

      {/* ═══ LINKS TAB ═══ */}
      {activeTab === "links" && (
        <LinksManager
          links={linkRegistry}
          libraryCategories={libraryCategories}
          findPage={(id) => findPageById(data, id)}
          usage={linkUsage}
          onRename={(id, term) => {
            const t = term.trim();
            if (!t) return false;
            if (linkRegistry.some(l => l.id !== id && normTitle(l.term) === normTitle(t))) return false;
            updateLink(id, { term: t });
            return true;
          }}
          onScope={(id, scope) => updateLink(id, { scope })}
          onRemove={removeLink}
          onOpenPage={(page, nw) => openRef({ kind: "library", category: page.category, weekKey: null, entry: page.entry }, { newWindow: nw })}
          onCreatePage={(id) => followLinkById(id, { history: [] })}
          onOpenRef={(r, nw) => openRef(r, { newWindow: nw })}
          getCatColor={(c) => getNoteCatColor(c, libraryCategories)}
        />
      )}

      {/* ═══ TO-DO TAB ═══ */}
      {activeTab === "todo" && (
        <div style={{ maxWidth: 1080 }}>
          {/* Weekly Tasks */}
          {(() => {
            // Tasks used to be generated from client sessions ("— progress note");
            // that's tracked elsewhere now, so only tasks you add yourself show here.
            const autoTasks = [];
            const manualTasks = data.manualWeeklyTasks || [];
            const allWeeklyTasks = [...autoTasks, ...manualTasks.map(t => ({ ...t, id: t.id }))];
            const weekChecks = (data.weeklyTaskChecks || {})[viewingMonday] || {};
            const toggleWeeklyCheck = (taskId) => {
              const newChecks = { ...data.weeklyTaskChecks || {} };
              const wc = { ...(newChecks[viewingMonday] || {}) };
              wc[taskId] = !wc[taskId];
              newChecks[viewingMonday] = wc;
              persist({ ...data, weeklyTaskChecks: newChecks });
            };
            const deleteManualWeeklyTask = (taskId) => { persist({ ...data, manualWeeklyTasks: (data.manualWeeklyTasks || []).filter(t => t.id !== taskId) }); };
            const checkedCount = allWeeklyTasks.filter(t => weekChecks[t.id]).length;
            return (
              <div style={{ marginBottom: 12 }}>
                <div onClick={() => toggleCollapse("weeklyTasks")} data-cat-head style={{ display: "flex", alignItems: "center", cursor: "pointer", userSelect: "none", ...headLook(0) }}>
                  <CollapseArrow collapsed={data.collapsed.weeklyTasks} />
                  <span style={{ fontSize: 16, fontWeight: 600, color: "#2B2B2B" }}>Weekly tasks</span>
                  <button onClick={e => { e.stopPropagation(); setModal({ type: "addWeeklyTask" }); }} style={{ fontSize: 14, lineHeight: 1, padding: "0 4px", border: "none", marginLeft: 6, background: "transparent", color: "#999996", cursor: "pointer" }}>+</button>
                  <span style={{ fontSize: 12, color: "#999996", marginLeft: 4 }}>{checkedCount}/{allWeeklyTasks.length}</span>
                </div>
                {!data.collapsed.weeklyTasks && (
                  <div style={{ paddingLeft: 4, paddingTop: 6 }}>
                    {allWeeklyTasks.length === 0 && <div style={{ fontSize: 12, color: "#999996", paddingLeft: 8, fontStyle: "italic" }}>no tasks this week</div>}
                    {allWeeklyTasks.map(task => {
                      const checked = weekChecks[task.id] || false;
                      return (
                        <div key={task.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "3px 0 3px 8px" }}>
                          <input type="checkbox" checked={checked} onChange={() => toggleWeeklyCheck(task.id)} style={{ marginTop: 3, cursor: "pointer" }} />
                          <span style={{ fontSize: 15, lineHeight: 1.5, flex: 1, color: checked ? "#999996" : "#2B2B2B", textDecoration: checked ? "line-through" : "none" }}>
                            {task.day && <span style={{ fontSize: 12, color: "#999996", marginRight: 4 }}>{task.day}</span>}
                            {task.text}
                          </span>
                          {task.manual && (
                            <button onClick={() => deleteManualWeeklyTask(task.id)} style={{ fontSize: 14, padding: "2px 6px", border: "none", background: "transparent", color: "#666663", cursor: "pointer", lineHeight: 1, borderRadius: 4 }}
                              onMouseEnter={e => { e.currentTarget.style.color = "#A32D2D"; e.currentTarget.style.background = "#FCEBEB"; }}
                              onMouseLeave={e => { e.currentTarget.style.color = "#666663"; e.currentTarget.style.background = "transparent"; }}
                              title="Remove">&times;</button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Inbox (was "Anytime — by priority") */}
          <div style={{ marginBottom: 12 }}>
            <div onClick={() => toggleCollapse("anytime")} data-inbox-header data-cat-head style={{ display: "flex", alignItems: "center", cursor: "pointer", userSelect: "none", ...headLook(0) }}>
              <CollapseArrow collapsed={data.collapsed.anytime} />
              <InlineName value={inboxName} onRename={renameInbox} style={{ fontSize: 16, fontWeight: 600, color: "#2B2B2B" }} />
              {data.collapsed.anytime && (
                <span style={{ fontSize: 12, color: "#999996", marginLeft: 6 }}>{PRIORITIES.reduce((n, p) => n + (data.todos.priority[p] || []).length, 0)}</span>
              )}
            </div>
            {!data.collapsed.anytime && (
              <div style={{ paddingTop: 8, display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: "4px 16px" }}>
                {[PRIORITIES].map(row => row.map(priority => {
                  const pc = priorityColors[priority];
                  const items = data.todos.priority[priority] || [];
                  const collapseKey = "pri_" + priority;
                  const isCollapsed = data.collapsed[collapseKey];
                  return (
                    <div key={priority} style={{
                      marginBottom: 6,
                      borderRadius: 6,
                      background: isDropInSection("priority", priority) ? "#F4F9FE" : "transparent",
                      outline: isDropInSection("priority", priority) ? "1px dashed #85B7EB" : "1px dashed transparent",
                      transition: "background 0.1s",
                    }}
                      onDragOver={e => { if (!isCollapsed) handleDragOver(e, "priority", priority, items.length); }}
                      onDrop={e => { if (!isCollapsed) handleDrop(e, "priority", priority, items.length); }}>
                      <div onClick={() => toggleCollapse(collapseKey)} style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: isCollapsed ? 0 : 4, cursor: "pointer", userSelect: "none" }}>
                        <CollapseArrow collapsed={isCollapsed} />
                        <span style={{ fontSize: 12, fontWeight: 500, padding: "2px 8px", borderRadius: "8px", background: pc.bg, color: pc.text }}>{priority}</span>
                        <button onClick={e => { e.stopPropagation(); setModal({ type: "addTodo", section: "priority", subKey: priority }); }} style={{ fontSize: 14, lineHeight: 1, padding: "0 4px", border: "none", background: "transparent", color: "#999996", cursor: "pointer" }}>+</button>
                        {isCollapsed && items.length > 0 && <span style={{ fontSize: 12, color: "#999996" }}>{items.length}</span>}
                      </div>
                      {!isCollapsed && (
                        <>
                          {items.length === 0 && (
                            <div
                              onDragOver={e => handleDragOver(e, "priority", priority, 0)}
                              onDrop={e => handleDrop(e, "priority", priority, 0)}
                              style={{ fontSize: 12, color: "#999996", fontStyle: "italic", borderRadius: 4, padding: "8px 8px", minHeight: 28 }}
                            >nothing current</div>
                          )}
                          {items.map((item, idx) => (
                            <div key={item.id}>
                              {isDropHere("priority", priority, idx) && dropIndicator}
                              <div draggable onDragStart={e => handleDragStart(e, "priority", priority, item.id)} onDragEnd={handleDragEnd}
                                onDragOver={e => handleDragOver(e, "priority", priority, idx)} onDrop={e => handleDrop(e, "priority", priority, idx)}
                                data-entry-id={item.id}
                                style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "6px 0 6px 8px", cursor: "grab",
                                  borderRadius: 4, background: isHighlighted(item.id) ? "#FFF3BF" : "transparent", transition: "background 0.6s" }}>
                                <input type="checkbox" checked={false} onChange={() => checkTodoItem("priority", priority, item.id)} style={{ marginTop: 4, cursor: "pointer" }} />
                                <span onClick={() => setModal({ type: "editTodo", section: "priority", subKey: priority, item: { ...item, _moveTarget: "" } })}
                                  style={{ fontSize: 15, fontWeight: item.bold ? 700 : 400, cursor: "pointer", lineHeight: 1.5, color: item.color ? TODO_COLORS.find(c => c.name === item.color)?.color || "#2B2B2B" : "#2B2B2B", flexShrink: 1, minWidth: 0 }}
                                  onMouseEnter={e => e.currentTarget.style.textDecoration = "underline"} onMouseLeave={e => e.currentTarget.style.textDecoration = "none"}>{item.text}</span>
                                {plannedBadge(item)}
                                <span style={{ flex: 1 }} />
                                <span style={{ fontSize: 12, color: "#999996", cursor: "grab", padding: "2px 2px", userSelect: "none" }}>&#8942;</span>
                              </div>
                              {idx === items.length - 1 && isDropHere("priority", priority, idx + 1) && dropIndicator}
                            </div>
                          ))}
                          {items.length > 0 && <div style={{ height: 16 }} onDragOver={e => handleDragOver(e, "priority", priority, items.length)} onDrop={e => handleDrop(e, "priority", priority, items.length)} />}
                        </>
                      )}
                    </div>
                  );
                }))}
              </div>
            )}
          </div>

          {/* Flat categories */}
          {(() => {
            const hiddenCats = getHiddenSet(flatCategories, data.categoryIndents, data.hiddenNested);
            return flatCategories.map((cat, catIdx) => {
              if (hiddenCats.has(cat)) return null;
              const all = data.todos.flat[cat] || [];
              const items = all.filter(it => !it.later);
              const laterItems = all.filter(it => it.later);
              const laterOpen = !!(data.laterOpen || {})[cat];
              // display position → position in the stored list
              const realIdx = (list, i, zone) => (i < list.length
                ? all.indexOf(list[i])
                : (list.length ? all.indexOf(list[list.length - 1]) + 1 : (zone === "later" ? all.length : 0)));
              const mainEnd = realIdx(items, items.length, "main");
              const cc = getCatColor(cat, flatCategories);
              const indent = (data.categoryIndents || {})[cat] || 0;
              const children = getChildCategories(flatCategories, data.categoryIndents, catIdx);
              const nestedHidden = (data.hiddenNested || {})[cat];
              const row = (item, rIdx, zone, endIdx) => (
                <div key={item.id}>
                  {isDropHere("flat", cat, rIdx, zone) && dropIndicator}
                  <div draggable onDragStart={e => handleDragStart(e, "flat", cat, item.id)} onDragEnd={handleDragEnd}
                    onDragOver={e => handleDragOver(e, "flat", cat, rIdx, zone)} onDrop={e => handleDrop(e, "flat", cat, rIdx, zone)}
                    data-entry-id={item.id}
                    style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "6px 0 6px 8px", cursor: "grab",
                      borderRadius: 4, background: isHighlighted(item.id) ? "#FFF3BF" : "transparent", transition: "background 0.6s" }}>
                    <input type="checkbox" checked={false} onChange={() => checkTodoItem("flat", cat, item.id)} style={{ marginTop: 4, cursor: "pointer" }} />
                    <span onClick={() => setModal({ type: "editTodo", section: "flat", subKey: cat, item: { ...item, _moveTarget: "" } })}
                      style={{ fontSize: 15, fontWeight: item.bold ? 700 : 400, cursor: "pointer", lineHeight: 1.5, color: item.color ? TODO_COLORS.find(c => c.name === item.color)?.color || "#2B2B2B" : (zone === "later" ? "#666663" : "#2B2B2B"), flexShrink: 1, minWidth: 0 }}
                      onMouseEnter={e => e.currentTarget.style.textDecoration = "underline"} onMouseLeave={e => e.currentTarget.style.textDecoration = "none"}>{item.text}</span>
                    {plannedBadge(item)}
                    <span style={{ flex: 1 }} />
                    <span style={{ fontSize: 12, color: "#999996", cursor: "grab", padding: "2px 2px", userSelect: "none" }}>&#8942;</span>
                  </div>
                  {endIdx !== null && isDropHere("flat", cat, endIdx, zone) && dropIndicator}
                </div>
              );
              return (
              <div key={cat} data-todo-cat={cat} {...catDropProps("todo", cat)} style={catBlockLook(indent, children.length > 0 && !nestedHidden, 12)}>
                {catDropLine("todo", cat)}
                <div onClick={() => toggleCollapse(cat)} {...catDragProps("todo", cat)}
                  onDragOver={e => { if (data.collapsed[cat]) handleDragOver(e, "flat", cat, mainEnd, "main"); }}
                  onDrop={e => { if (data.collapsed[cat]) handleDrop(e, "flat", cat, mainEnd, "main"); }}
                  title="Click to open or close · drag to move the category"
                  data-cat-head
                  style={{
                    display: "flex", alignItems: "center", cursor: "pointer", userSelect: "none",
                    borderRadius: 4,
                    ...headLook(indent),
                    ...(data.collapsed[cat] && isDropInSection("flat", cat) ? { background: "#F4F9FE" } : {}),
                  }}>
                  <CollapseArrow collapsed={data.collapsed[cat]} />
                  <InlineName value={cat} onRename={n => renameTodoCategory(cat, n)} style={{ fontSize: 16, fontWeight: indent > 0 ? 500 : 600, color: indent > 0 ? "#666663" : "#2B2B2B" }} />
                  <button onClick={e => { e.stopPropagation(); setModal({ type: "addTodo", section: "flat", subKey: cat }); }} style={{ fontSize: 14, lineHeight: 1, padding: "0 4px", border: "none", marginLeft: 6, background: "transparent", color: "#999996", cursor: "pointer" }}>+</button>
                  <span style={{ fontSize: 12, color: "#999996", marginLeft: 4 }}>{items.length}</span>
                  {children.length > 0 && (
                    <NestedToggle hidden={nestedHidden} count={children.length} onClick={() => toggleHiddenNested(cat)} />
                  )}
                </div>
                {!data.collapsed[cat] && (
                  <div style={{
                    paddingLeft: 4, paddingTop: 6, borderRadius: 6,
                    background: isDropInSection("flat", cat, "main") ? "#F4F9FE" : "transparent",
                    outline: isDropInSection("flat", cat, "main") ? "1px dashed #85B7EB" : "1px dashed transparent",
                    transition: "background 0.1s",
                  }}
                    onDragOver={e => handleDragOver(e, "flat", cat, mainEnd, "main")}
                    onDrop={e => handleDrop(e, "flat", cat, mainEnd, "main")}>
                    {items.length === 0 && (
                      <div
                        onDragOver={e => handleDragOver(e, "flat", cat, mainEnd, "main")}
                        onDrop={e => handleDrop(e, "flat", cat, mainEnd, "main")}
                        style={{ fontSize: 12, color: "#999996", fontStyle: "italic", borderRadius: 4, padding: "8px 8px", minHeight: 28 }}
                      >nothing here</div>
                    )}
                    {items.map((item, idx) => row(item, realIdx(items, idx, "main"), "main", idx === items.length - 1 ? mainEnd : null))}
                    {items.length > 0 && <div style={{ height: 10 }} onDragOver={e => handleDragOver(e, "flat", cat, mainEnd, "main")} onDrop={e => handleDrop(e, "flat", cat, mainEnd, "main")} />}

                    {/* Later — parked items, closed by default */}
                    <div data-later={cat}
                      onDragOver={e => handleDragOver(e, "flat", cat, all.length, "later")}
                      onDrop={e => handleDrop(e, "flat", cat, all.length, "later")}
                      style={{ borderRadius: 6, marginTop: 2, marginBottom: 4,
                        background: isDropInSection("flat", cat, "later") ? "#F4F9FE" : "transparent",
                        outline: isDropInSection("flat", cat, "later") ? "1px dashed #85B7EB" : "1px dashed transparent" }}>
                      <div onClick={() => toggleLater(cat)} data-later-toggle={cat}
                        title={laterOpen ? "Close Later" : "Open Later — items parked for another time"}
                        style={{ display: "inline-flex", alignItems: "center", gap: 2, padding: "2px 8px", fontSize: 12, color: "#999996", cursor: "pointer", userSelect: "none", borderRadius: 4 }}
                        onMouseEnter={e => { e.currentTarget.style.background = "#f2f1ee"; }}
                        onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }}>
                        <CollapseArrow collapsed={!laterOpen} />
                        <span>Later</span>
                        {laterItems.length > 0 && <span style={{ fontSize: 12, marginLeft: 4 }}>{laterItems.length}</span>}
                      </div>
                      {laterOpen && (
                        <div style={{ paddingLeft: 14, paddingBottom: 4 }}>
                          {laterItems.length === 0 && (
                            <div style={{ fontSize: 12, color: "#b4b2a9", fontStyle: "italic", padding: "4px 8px" }}>drag items here to park them</div>
                          )}
                          {laterItems.map((item, idx) => row(item, realIdx(laterItems, idx, "later"), "later", idx === laterItems.length - 1 ? all.length : null))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
            });
          })()}

          {/* Overdue */}
          {data.showOverdue && (() => {
            const items = getOverdue();
            return (
              <div data-overdue-section style={{ marginTop: 16, padding: "12px", background: "#FFFDFA", borderRadius: "8px", borderLeft: "3px solid #F09595" }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: "#A32D2D", marginBottom: 8 }}>Overdue</div>
                {items.length === 0 && <div style={{ fontSize: 12, color: "#999996", fontStyle: "italic" }}>nothing overdue</div>}
                {items.map(item => (
                  <div key={item.id} data-overdue-id={item.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "3px 0 3px 4px" }}>
                    <input type="checkbox" checked={false} onChange={() => checkTodoItem(item._section, item._subKey, item.id)} style={{ marginTop: 5, cursor: "pointer" }} />
                    <span onClick={() => setModal({ type: "editTodo", section: item._section, subKey: item._subKey, item: { ...item, _moveTarget: "" } })}
                      style={{ fontSize: 15, color: item.color ? TODO_COLORS.find(c => c.name === item.color)?.color || "#2B2B2B" : "#2B2B2B", fontWeight: item.bold ? 700 : 400, lineHeight: 1.5, cursor: "pointer" }}>{item.text}</span>
                    <span style={{ fontSize: 12, color: "#999996", whiteSpace: "nowrap", marginTop: 3 }}>{item._section === "priority" ? inboxName : item._subKey}</span>
                    <span style={{ fontSize: 12, color: "#A32D2D", marginLeft: "auto", whiteSpace: "nowrap", marginTop: 3 }}>{overdueLabel(item._due)}</span>
                    <button data-move-today onClick={() => moveToToday(item._section, item._subKey, item.id)} title="Plan it for today instead"
                      style={{ fontSize: 11, padding: "1px 6px", background: "transparent", color: "#666663", borderColor: "#DDD7CC", whiteSpace: "nowrap" }}>→ Today</button>
                  </div>
                ))}
              </div>
            );
          })()}

          {/* Completed this week */}
          {data.showCompleted && (() => {
            const weekCompleted = data.completed.filter(it => it.completedWeek === viewingMonday || (!it.completedWeek && viewingMonday === getMondayStr(0)));
            return (
              <div style={{ marginTop: 16, padding: "12px", background: "#FFFDFA", borderRadius: "8px" }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: "#666663", marginBottom: 8 }}>Done this week ({formatDate(weekDates[0])} – {formatDate(weekDates[6])})</div>
                {weekCompleted.length === 0 && <div style={{ fontSize: 12, color: "#999996", fontStyle: "italic" }}>nothing completed this week</div>}
                {weekCompleted.slice().reverse().map(item => (
                  <div key={item.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "3px 0 3px 4px" }}>
                    <input type="checkbox" checked={true} onChange={() => uncheckCompleted(item.id)} style={{ marginTop: 3, cursor: "pointer" }} />
                    <span style={{ fontSize: 15, color: "#999996", textDecoration: "line-through", lineHeight: 1.5 }}>{item.text}</span>
                    <span style={{ fontSize: 12, color: "#999996", marginLeft: "auto", whiteSpace: "nowrap" }}>{formatCompletedDate(item.completedAt)}</span>
                  </div>
                ))}
              </div>
            );
          })()}

          {/* All completed */}
          {data.showAllCompleted && (
            <div style={{ marginTop: 16, padding: "12px", background: "#FFFDFA", borderRadius: "8px" }}>
              <div style={{ fontSize: 13, fontWeight: 500, color: "#666663", marginBottom: 8 }}>All completed</div>
              {data.completed.length === 0 && <div style={{ fontSize: 12, color: "#999996", fontStyle: "italic" }}>nothing completed yet</div>}
              {data.completed.slice().reverse().map(item => (
                <div key={item.id} data-entry-id={"done-" + item.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "3px 0 3px 4px",
                  borderRadius: 4, background: isHighlighted("done-" + item.id) ? "#FFF3BF" : "transparent", transition: "background 0.6s" }}>
                  <input type="checkbox" checked={true} onChange={() => uncheckCompleted(item.id)} style={{ marginTop: 3, cursor: "pointer" }} />
                  <span style={{ fontSize: 15, color: "#999996", textDecoration: "line-through", lineHeight: 1.5 }}>{item.text}</span>
                  <span style={{ fontSize: 12, color: "#999996", marginLeft: "auto", whiteSpace: "nowrap" }}>{formatCompletedDate(item.completedAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ═══ NOTES TAB ═══ */}
      {activeTab === "notes" && (
        <div style={{ maxWidth: 880 }}>
          {(() => {
            const hiddenCats = getHiddenSet(noteCategories, data.noteIndents, data.noteHiddenNested);
            return noteCategories.map((cat, catIdx) => {
            if (hiddenCats.has(cat)) return null;
            const weekNotes = getWeekNotes();
            // newest first, except cards you've dragged into place
            const entries = orderEntries("note", weekNotes[cat] || []);
            const cc = getNoteCatColor(cat, noteCategories);
            const isCollapsed = (data.noteCollapsed || {})[cat];
            const indent = (data.noteIndents || {})[cat] || 0;
            const children = getChildCategories(noteCategories, data.noteIndents, catIdx);
            const nestedHidden = (data.noteHiddenNested || {})[cat];
            return (
              <div key={cat} {...catDropProps("note", cat)} style={catBlockLook(indent, children.length > 0 && !nestedHidden, indent > 0 ? 12 : 16)}>
                {catDropLine("note", cat)}
                <div onClick={() => toggleNoteCollapse(cat)} data-cat-header={cat} {...catDragProps("note", cat)} {...categoryDropProps("note", cat, viewingMonday)}
                  title="Click to open or close · drag to move the category"
                  data-cat-head
                  style={{
                  display: "flex", alignItems: "center", cursor: "pointer", userSelect: "none",
                  ...headLook(indent),
                  ...headerDropStyle(cat),
                }}>
                  <CollapseArrow collapsed={isCollapsed} />
                  <InlineName value={cat} onRename={n => renameNoteCategory(cat, n)} style={{ fontSize: 16, fontWeight: indent > 0 ? 500 : 600, color: indent > 0 ? "#666663" : "#2B2B2B" }} />
                  <button onClick={e => { e.stopPropagation(); setModal({ type: "addNote", category: cat }); }} style={{
                    fontSize: 14, lineHeight: 1, padding: "0 4px", border: "none", marginLeft: 6,
                    background: "transparent", color: "#999996", cursor: "pointer",
                  }}>+</button>
                  <span style={{ fontSize: 12, color: "#999996", marginLeft: 4 }}>{entries.length}</span>
                  {!isCollapsed && expandAllButton("note", cat, viewingMonday, entries)}
                  {children.length > 0 && (
                    <NestedToggle hidden={nestedHidden} count={children.length} onClick={() => toggleNoteHiddenNested(cat)} />
                  )}
                </div>
                {!isCollapsed && (
                  <div style={{ paddingTop: 8 }}>
                    {entries.length === 0 && (
                      <div style={{ fontSize: 12, color: "#999996", paddingLeft: 8, fontStyle: "italic" }}>
                        no entries this week
                      </div>
                    )}
                    {entries.map(entry => renderEntryCard("note", cat, viewingMonday, entry, cc))}
                  </div>
                )}
              </div>
            );
            });
          })()}

          {noteCategories.length === 0 && (
            <div style={{ fontSize: 13, color: "#999996", fontStyle: "italic", padding: "20px 0", textAlign: "center" }}>
              No categories yet. Click ⚙ Categories to add some.
            </div>
          )}
        </div>
      )}

      {/* ═══ LIBRARY TAB ═══ */}
      {activeTab === "library" && (
        <div style={{ maxWidth: 880 }}>
          {(() => {
            const hiddenCats = getHiddenSet(libraryCategories, data.libraryIndents, data.libraryHiddenNested);
            return libraryCategories.map((cat, catIdx) => {
            if (hiddenCats.has(cat)) return null;
            const entries = orderEntries("library", (data.library || {})[cat] || []);
            const cc = getNoteCatColor(cat, libraryCategories);
            const isCollapsed = (data.libraryCollapsed || {})[cat];
            const indent = (data.libraryIndents || {})[cat] || 0;
            const children = getChildCategories(libraryCategories, data.libraryIndents, catIdx);
            const nestedHidden = (data.libraryHiddenNested || {})[cat];
            return (
              <div key={cat} {...catDropProps("library", cat)} style={catBlockLook(indent, children.length > 0 && !nestedHidden, indent > 0 ? 12 : 16)}>
                {catDropLine("library", cat)}
                <div onClick={() => toggleLibraryCollapse(cat)} data-cat-header={cat} {...catDragProps("library", cat)} {...categoryDropProps("library", cat, null)}
                  title="Click to open or close · drag to move the category"
                  data-cat-head
                  style={{
                  display: "flex", alignItems: "center", cursor: "pointer", userSelect: "none",
                  ...headLook(indent),
                  ...headerDropStyle(cat),
                }}>
                  <CollapseArrow collapsed={isCollapsed} />
                  <InlineName value={cat} onRename={n => renameLibraryCategory(cat, n)} style={{ fontSize: 16, fontWeight: indent > 0 ? 500 : 600, color: indent > 0 ? "#666663" : "#2B2B2B" }} />
                  <button onClick={e => { e.stopPropagation(); setModal({ type: "addLibrary", category: cat }); }} style={{
                    fontSize: 14, lineHeight: 1, padding: "0 4px", border: "none", marginLeft: 6,
                    background: "transparent", color: "#999996", cursor: "pointer",
                  }}>+</button>
                  <span style={{ fontSize: 12, color: "#999996", marginLeft: 4 }}>{entries.length}</span>
                  {!isCollapsed && expandAllButton("library", cat, null, entries)}
                  {children.length > 0 && (
                    <NestedToggle hidden={nestedHidden} count={children.length} onClick={() => toggleLibraryHiddenNested(cat)} />
                  )}
                </div>
                {!isCollapsed && (
                  <div style={{ paddingTop: 8 }}>
                    {entries.length === 0 && (
                      <div style={{ fontSize: 12, color: "#999996", paddingLeft: 8, fontStyle: "italic" }}>no entries</div>
                    )}
                    {(() => {
                      const t = libraryTree(entries);
                      return entries.map((entry, i) => t.hidden.has(entry.id) ? null : renderEntryCard("library", cat, null, entry, cc, {
                        level: t.levels[i], children: t.childCount[i],
                        canIndent: i > 0 && t.levels[i] < Math.min(MAX_PAGE_INDENT, t.levels[i - 1] + 1),
                      }));
                    })()}
                  </div>
                )}
              </div>
            );
            });
          })()}

          {libraryCategories.length === 0 && (
            <div style={{ fontSize: 13, color: "#999996", fontStyle: "italic", padding: "20px 0", textAlign: "center" }}>
              No categories yet. Click ⚙ Categories to add some.
            </div>
          )}
        </div>
      )}

      {/* ═══ MODALS ═══ */}
      {modal?.type === "importIcs" && (
        <Modal onClose={() => setModal(null)}>
          {(() => {
            const ImportPreview = () => {
              const [selected, setSelected] = useState(modal.events.map(() => true));
              const [categories, setCategories] = useState(modal.events.map(() => "Personal"));
              const toggleSelect = (idx) => {
                const next = [...selected];
                next[idx] = !next[idx];
                setSelected(next);
              };
              const handleImport = () => {
                const newSchedule = JSON.parse(JSON.stringify(data.schedule));
                modal.events.forEach((ev, idx) => {
                  if (!selected[idx]) return;
                  const event = { ...ev, category: categories[idx] };
                  delete event.dayKey;
                  newSchedule[ev.dayKey] = sortByTime([...newSchedule[ev.dayKey], event]);
                });
                persist({ ...data, schedule: newSchedule });
                setModal(null);
              };
              const selectedCount = selected.filter(Boolean).length;
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ fontSize: 16, fontWeight: 500 }}>Import events</div>
                  <div style={{ fontSize: 12, color: "#666663" }}>
                    Found {modal.events.length} event{modal.events.length !== 1 ? "s" : ""}. Select which to import and set categories.
                  </div>
                  <div style={{ maxHeight: 400, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
                    {modal.events.map((ev, idx) => (
                      <div key={idx} style={{
                        display: "flex", alignItems: "flex-start", gap: 8,
                        padding: "8px 10px", background: selected[idx] ? "#FFFDFA" : "transparent",
                        borderRadius: 8, border: selected[idx] ? "1px solid #DDD7CC" : "1px solid transparent",
                        opacity: selected[idx] ? 1 : 0.5,
                      }}>
                        <input type="checkbox" checked={selected[idx]} onChange={() => toggleSelect(idx)}
                          style={{ marginTop: 3, cursor: "pointer" }} />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: 500, color: "#2B2B2B" }}>
                            <span style={{ fontWeight: 700 }}>{ev.dayKey} {ev.time}{ev.endTime ? `–${ev.endTime}` : ""}</span>{" "}
                            {ev.text}
                          </div>
                          {ev.notes && <div style={{ fontSize: 12, color: "#999996", marginTop: 2 }}>{ev.notes.slice(0, 80)}{ev.notes.length > 80 ? "..." : ""}</div>}
                          <div style={{ fontSize: 12, color: "#999996", marginTop: 2 }}>
                            {ev.recurrence === "weekly" ? "Repeats weekly" : ev.recurrence === "biweekly" ? "Repeats biweekly" : "One-time"}
                            {ev.eventDate ? ` · Week of ${ev.eventDate}` : ""}
                          </div>
                        </div>
                        <select value={categories[idx]} onChange={e => {
                          const next = [...categories];
                          next[idx] = e.target.value;
                          setCategories(next);
                        }} style={{ fontSize: 12, padding: "3px 6px", marginTop: 2 }}>
                          {EVENT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
                    <button onClick={() => setModal(null)}>Cancel</button>
                    <button onClick={handleImport} disabled={selectedCount === 0} style={{
                      background: selectedCount > 0 ? "#E6F1FB" : "#f2f1ee",
                      color: selectedCount > 0 ? "#185FA5" : "#999996",
                      borderColor: selectedCount > 0 ? "#85B7EB" : "#DDD7CC",
                    }}>Import {selectedCount} event{selectedCount !== 1 ? "s" : ""}</button>
                  </div>
                </div>
              );
            };
            return <ImportPreview />;
          })()}
        </Modal>
      )}
      {modal?.type === "addSchedule" && (
        <Modal onClose={() => setModal(null)}>
          <ScheduleItemForm onSave={item => addScheduleItem(modal.day, item)} onCancel={() => setModal(null)} />
        </Modal>
      )}
      {modal?.type === "editSchedule" && (
        <Modal onClose={() => setModal(null)}>
          <ScheduleItemForm item={modal.item}
            dayKey={modal.displayDay || modal.day}
            viewingMonday={viewingMonday}
            isRecurring={modal.item.recurrence !== "none"}
            isSkipped={modal.item.skipDates && modal.item.skipDates.includes(viewingMonday)}
            hasOverride={!!modal.item.weekOverrides?.[viewingMonday]}
            onSave={updates => editScheduleItem(modal.day, modal.item.id, updates)}
            onSaveOverride={overrideFields => saveScheduleOverride(modal.day, modal.item.id, overrideFields)}
            onRevertOverride={() => revertScheduleOverride(modal.day, modal.item.id)}
            onCancel={() => setModal(null)}
            onDelete={() => deleteScheduleItem(modal.day, modal.item.id)}
            onSkip={() => toggleSkipScheduleItem(modal.day, modal.item.id)} />
        </Modal>
      )}
      {modal?.type === "addTodo" && (
        <Modal onClose={() => setModal(null)}>
          <TodoItemForm viewingMonday={viewingMonday} onSave={item => addTodoItem(modal.section, modal.subKey, item)} onCancel={() => setModal(null)} />
        </Modal>
      )}
      {modal?.type === "editTodo" && (
        <Modal onClose={() => setModal(null)}>
          <TodoItemForm item={modal.item}
            viewingMonday={viewingMonday}
            categories={allMoveTargets.filter(c => c !== modal.subKey)}
            allowLater={modal.section === "flat"}
            onSave={updates => editTodoItem(modal.section, modal.subKey, modal.item.id, updates)}
            onCancel={() => setModal(null)}
            onDelete={() => deleteTodoItem(modal.section, modal.subKey, modal.item.id)} />
        </Modal>
      )}
      {modal?.type === "addWeeklyTask" && (
        <Modal onClose={() => setModal(null)}>
          {(() => {
            const WeeklyTaskForm = () => {
              const [text, setText] = useState("");
              const ref = useRef(null);
              useEffect(() => { ref.current?.focus(); }, []);
              const handleSave = () => {
                if (text.trim()) {
                  persist({ ...data, manualWeeklyTasks: [...(data.manualWeeklyTasks || []), { id: uid(), text: text.trim(), manual: true }] });
                  setModal(null);
                }
              };
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ fontSize: 16, fontWeight: 500 }}>New weekly task</div>
                  <input ref={ref} placeholder="e.g. Submit timesheet" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") handleSave(); }} />
                  <div style={{ fontSize: 12, color: "#999996" }}>This task will appear every week in your weekly tasks list.</div>
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <button onClick={() => setModal(null)}>Cancel</button>
                    <button onClick={handleSave} style={{ background: "#E6F1FB", color: "#185FA5", borderColor: "#85B7EB" }}>Add</button>
                  </div>
                </div>
              );
            };
            return <WeeklyTaskForm />;
          })()}
        </Modal>
      )}
      {modal?.type === "manageCategories" && (
        <Modal onClose={() => setModal(null)}>
          <ManageCategoriesModal
            title="Manage to-do categories"
            description="Drag to reorder, rename inline, or remove categories. Use ← → arrows to indent subcategories."
            categories={flatCategories}
            palette={FLAT_CAT_PALETTE}
            reservedNames={PRIORITIES}
            indents={data.categoryIndents || {}}
            onSave={handleManageCategories}
            onClose={() => setModal(null)}
          />
        </Modal>
      )}
      {modal?.type === "manageNoteCategories" && (
        <Modal onClose={() => setModal(null)}>
          <ManageCategoriesModal
            title="Manage note categories"
            description="Drag to reorder, rename inline, or remove categories. Use ← → arrows to nest subcategories."
            categories={noteCategories}
            palette={NOTE_CAT_PALETTE}
            reservedNames={[]}
            indents={data.noteIndents || {}}
            onSave={handleManageNoteCategories}
            onClose={() => setModal(null)}
          />
        </Modal>
      )}
      {modal?.type === "addNote" && (
        <Modal wide onClose={() => setModal(null)}>
          <NoteEntryForm
            key={tabOfModal(modal).entryId}
            {...modalLinkProps(modal)}
            onSave={(text, title, prefs) => { leaveModal(modal, text, title, prefs); setModal(null); }}
            onCancel={() => setModal(null)}
            onPopOut={isMobile ? undefined : (text, title, prefs) => popOutModal(modal, text, title, prefs)}
            todoCategories={[
              ...PRIORITIES.map(p => ({ name: p, label: `⚡ ${p}`, section: "priority", ...priorityColors[p] })),
              ...flatCategories.map(c => ({ name: c, label: c, section: "flat", ...getCatColor(c, flatCategories) })),
            ]}
            onAddTodo={(todoText, cat) => {
              const newItem = { id: uid(), text: todoText, bold: false, checked: false };
              const newTodos = JSON.parse(JSON.stringify(data.todos));
              if (cat.section === "priority") newTodos.priority[cat.name] = [...(newTodos.priority[cat.name] || []), newItem];
              else newTodos.flat[cat.name] = [...(newTodos.flat[cat.name] || []), newItem];
              persist({ ...data, todos: newTodos });
            }}
          />
        </Modal>
      )}
      {modal?.type === "editNote" && (
        <Modal wide onClose={() => setModal(null)}>
          <NoteEntryForm
            key={modal.entry.id}
            entry={modal.entry}
            {...modalLinkProps(modal)}
            onSave={(text, title, prefs) => editNoteEntry(modal.category, modal.entry.id, text, title, modal.weekKey, prefs)}
            onCancel={() => setModal(null)}
            onPopOut={isMobile ? undefined : (text, title, prefs) => popOutModal(modal, text, title, prefs)}
            onDelete={() => deleteNoteEntry(modal.category, modal.entry.id, modal.weekKey)}
            todoCategories={[
              ...PRIORITIES.map(p => ({ name: p, label: `⚡ ${p}`, section: "priority", ...priorityColors[p] })),
              ...flatCategories.map(c => ({ name: c, label: c, section: "flat", ...getCatColor(c, flatCategories) })),
            ]}
            onAddTodo={(todoText, cat) => {
              const newItem = { id: uid(), text: todoText, bold: false, checked: false };
              const newTodos = JSON.parse(JSON.stringify(data.todos));
              if (cat.section === "priority") newTodos.priority[cat.name] = [...(newTodos.priority[cat.name] || []), newItem];
              else newTodos.flat[cat.name] = [...(newTodos.flat[cat.name] || []), newItem];
              persist({ ...data, todos: newTodos });
            }}
          />
        </Modal>
      )}
      {modal?.type === "manageLibraryCategories" && (
        <Modal onClose={() => setModal(null)}>
          <ManageCategoriesModal
            title="Manage library categories"
            description="Drag to reorder, rename inline, or remove categories. Use ← → arrows to nest subcategories."
            categories={libraryCategories}
            palette={NOTE_CAT_PALETTE}
            reservedNames={[]}
            indents={data.libraryIndents || {}}
            onSave={handleManageLibraryCategories}
            onClose={() => setModal(null)}
          />
        </Modal>
      )}
      {modal?.type === "addLibrary" && (
        <Modal wide onClose={() => setModal(null)}>
          <NoteEntryForm
            key={tabOfModal(modal).entryId}
            {...modalLinkProps(modal)}
            onSave={(text, title, prefs) => { leaveModal(modal, text, title, prefs); setModal(null); }}
            onCancel={() => setModal(null)}
            onPopOut={isMobile ? undefined : (text, title, prefs) => popOutModal(modal, text, title, prefs)}
            todoCategories={[
              ...PRIORITIES.map(p => ({ name: p, label: `⚡ ${p}`, section: "priority", ...priorityColors[p] })),
              ...flatCategories.map(c => ({ name: c, label: c, section: "flat", ...getCatColor(c, flatCategories) })),
            ]}
            onAddTodo={(todoText, cat) => {
              const newItem = { id: uid(), text: todoText, bold: false, checked: false };
              const newTodos = JSON.parse(JSON.stringify(data.todos));
              if (cat.section === "priority") newTodos.priority[cat.name] = [...(newTodos.priority[cat.name] || []), newItem];
              else newTodos.flat[cat.name] = [...(newTodos.flat[cat.name] || []), newItem];
              persist({ ...data, todos: newTodos });
            }}
          />
        </Modal>
      )}
      {modal?.type === "editLibrary" && (
        <Modal wide onClose={() => setModal(null)}>
          <NoteEntryForm
            key={modal.entry.id}
            entry={modal.entry}
            {...modalLinkProps(modal)}
            onSave={(text, title, prefs) => editLibraryEntry(modal.category, modal.entry.id, text, title, prefs)}
            onCancel={() => setModal(null)}
            onPopOut={isMobile ? undefined : (text, title, prefs) => popOutModal(modal, text, title, prefs)}
            onDelete={() => deleteLibraryEntry(modal.category, modal.entry.id)}
            todoCategories={[
              ...PRIORITIES.map(p => ({ name: p, label: `⚡ ${p}`, section: "priority", ...priorityColors[p] })),
              ...flatCategories.map(c => ({ name: c, label: c, section: "flat", ...getCatColor(c, flatCategories) })),
            ]}
            onAddTodo={(todoText, cat) => {
              const newItem = { id: uid(), text: todoText, bold: false, checked: false };
              const newTodos = JSON.parse(JSON.stringify(data.todos));
              if (cat.section === "priority") newTodos.priority[cat.name] = [...(newTodos.priority[cat.name] || []), newItem];
              else newTodos.flat[cat.name] = [...(newTodos.flat[cat.name] || []), newItem];
              persist({ ...data, todos: newTodos });
            }}
          />
        </Modal>
      )}
      {modal?.type === "createPage" && (
        <Modal onClose={() => setModal(null)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>Create page “{modal.title}”</div>
            <div style={{ fontSize: 13, color: "#666663" }}>Which Library category should it go in?</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {libraryCategories.map(c => {
                const cc = getNoteCatColor(c, libraryCategories);
                return (
                  <button key={c} onClick={() => followLink({ ...modal.args, chosenCategory: c })}
                    style={{ fontSize: 13, padding: "5px 12px", background: cc.bg, color: cc.text, borderColor: cc.text + "55", borderRadius: 6 }}>{c}</button>
                );
              })}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button onClick={() => setModal(null)}>Cancel</button>
            </div>
          </div>
        </Modal>
      )}
      {quickPick && (() => {
        const cfg = quickPickConfig();
        return <QuickPicker title={cfg.title} options={cfg.options} initialSel={cfg.initialSel || 0} onPick={cfg.pick} onClose={() => setQuickPick(null)} />;
      })()}
      {showKeys && <ShortcutsHelp onClose={() => setShowKeys(false)} />}
      {/* ═══ SEARCH ═══ */}
      {searchOpen && (
        <SearchModal
          data={data}
          flatCategories={flatCategories}
          noteCategories={noteCategories}
          libraryCategories={libraryCategories}
          initialQuery={searchQuery}
          onQueryChange={setSearchQuery}
          onSelect={goToSearchResult}
          onClose={() => setSearchOpen(false)}
        />
      )}

      {/* ═══ FLOATING NOTE PANELS ═══ */}
      {floatingNotes.map(p => {
        const cats = p.kind === "note" ? noteCategories : libraryCategories;
        const accent = getNoteCatColor(p.category, cats);
        const [, wm, wd] = (p.weekKey || "--").split("-");
        return (
          <FloatingNotePanel
            key={p.pid}
            title={p.category}
            subtitle={p.kind === "note" ? `Notes · week of ${Number(wm)}/${Number(wd)}` : "Library"}
            accent={accent}
            initialText={p.initialText}
            initialTitle={p.initialTitle}
            initialPrefs={p.initialPrefs}
            initialPos={p.initialPos}
            initialSize={p.initialSize}
            titleLinked={isLinkedPage(p.kind, lookupEntry(p))}
            initialMinimized={p.initialMinimized}
            onLayout={(chg) => updatePanel(p.pid, q => ({ ...q, ...chg }))}
            tabs={(p.tabs || []).map((t, i) => ({ key: t.kind + ":" + t.entryId, label: tabLabel(t), active: i === p.activeIdx }))}
            onTabSelect={(i) => selectPanelTab(p.pid, i)}
            onTabClose={(i) => closePanelTab(p.pid, i)}
            onTabNew={() => newPanelTab(p.pid)}
            docKey={p.kind + ":" + p.entryId}
            linkExists={pageExists}
            linkVersion={linkVersion}
            backlinks={(() => { const e = lookupEntry(p); return e ? getBacklinks(e.title, e.id) : []; })()}
            onFollow={(t, nw) => followLink({
              title: t, newWindow: nw, panelPid: p.pid, history: p.history || [],
              from: lookupEntry(p) ? { kind: p.kind, category: p.category, weekKey: p.weekKey, entryId: p.entryId } : null,
            })}
            onOpenRef={(ref, nw) => openRef(ref, {
              newWindow: nw, panelPid: p.pid, history: p.history || [],
              from: lookupEntry(p) ? { kind: p.kind, category: p.category, weekKey: p.weekKey, entryId: p.entryId } : null,
            })}
            onBack={p.history && p.history.length ? () => goBack({ history: p.history, panelPid: p.pid }) : undefined}
            backLabel={backLabelFor(p.history)}
            z={p.z}
            onFocus={() => { if (p.z !== zCounterRef.current) focusPanel(p.pid); }}
            onSave={(text, title, prefs) => savePanel(p, text, title, prefs)}
            linkCtx={{ kind: p.kind, category: p.category, entryId: p.entryId }}
            autoLinksFor={(prefs) => activeLinksFor({ kind: p.kind, category: p.category, entryId: p.entryId, ...prefs })}
            onCreateLink={(phrase) => createLink(phrase, { kind: p.kind, category: p.category })}
            onFollowAuto={(id, nw) => followLinkById(id, {
              newWindow: nw, panelPid: p.pid, history: p.history || [],
              from: lookupEntry(p) ? { kind: p.kind, category: p.category, weekKey: p.weekKey, entryId: p.entryId } : null,
            })}
            onClose={() => closePanel(p.pid)}
            onDelete={p.isNew && !((p.kind === "note" ? (data.notes?.[p.weekKey]?.[p.category] || []) : (data.library?.[p.category] || [])).some(e => e.id === p.entryId))
              ? undefined
              : () => deletePanelEntry(p)}
            todoCategories={[
              ...PRIORITIES.map(pr => ({ name: pr, label: `⚡ ${pr}`, section: "priority", ...priorityColors[pr] })),
              ...flatCategories.map(c => ({ name: c, label: c, section: "flat", ...getCatColor(c, flatCategories) })),
            ]}
            onAddTodo={addTodoFromNote}
          />
        );
      })}
    </div>
  );
}
