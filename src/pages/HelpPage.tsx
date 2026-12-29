import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { adapterReports } from "../adapterReports";
import type { Page } from "../components/Rail";
import { help as t, questions, type Question, type Topic } from "../locales/en/help";
import { searchTerms } from "../search";
import "./help.css";

const TOPICS = Object.keys(t.topics) as Topic[];
const textOf = (q: Question) => [q.question, q.answer, ...(q.steps ?? []), q.note, q.words].join(" ");
const adapterText = [t.topics.adapters, ...adapterReports.flatMap(a => [a.model, t.connections[a.connection]])].join(" ");

function Adapters() {
  return <>
    <table>
      <thead><tr><th scope="col">{t.adapter}</th><th scope="col">{t.connection}</th><th scope="col">{t.rate}</th></tr></thead>
      <tbody>{adapterReports.map(a => <tr key={`${a.model}/${a.connection}`}>
        <td>{a.model}</td><td>{t.connections[a.connection]}</td><td>{a.rateHz ? t.rateValue(a.rateHz, a.estimated) : t.noRate}</td>
      </tr>)}</tbody>
    </table>
    <p className="help-note">{t.rateNote}</p>
  </>;
}

function Entry({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  const entry = useRef<HTMLElement>(null);
  useEffect(() => { if (open) entry.current?.scrollIntoView({ block: "nearest" }); }, [open]);
  return <section ref={entry} className="help-entry">
    <h2><button type="button" aria-expanded={open} onClick={onToggle}>{title}<ChevronDown size={18}/></button></h2>
    {open && <div className="help-answer">{children}</div>}
  </section>;
}

export function HelpPage({ onOpen }: { onOpen: (page: Page) => void }) {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<Topic>();
  const [opened, setOpened] = useState("");
  const matches = searchTerms(query);
  const found = questions.filter(q => (!topic || q.topic === topic) && matches(textOf(q)));
  const adapters = (!topic || topic === "adapters") && matches(adapterText);
  const toggle = (title: string) => setOpened(opened === title ? "" : title);
  const showAdapters = () => { setQuery(""); setTopic("adapters"); };

  return <section className="card help">
    <div className="help-search"><input type="search" placeholder={t.search} aria-label={t.search} value={query} onChange={e => setQuery(e.target.value)}/></div>
    <div className="help-topics" role="group" aria-label={t.topic}>
      <button type="button" aria-pressed={!topic} onClick={() => setTopic(undefined)}>{t.all}</button>
      {TOPICS.map(id => <button key={id} type="button" aria-pressed={topic === id} onClick={() => setTopic(id)}>{t.topics[id]}</button>)}
    </div>
    <div className="help-list">
      {found.map(q => <Entry key={q.question} title={q.question} open={opened === q.question} onToggle={() => toggle(q.question)}>
        {q.answer && <p>{q.answer}</p>}
        {q.steps && <ol>{q.steps.map(step => <li key={step}>{step}</li>)}</ol>}
        {q.note && <p className="help-note">{q.note}</p>}
        {q.link === "adapters" ? <button type="button" className="btn" onClick={showAdapters}>{t.topics.adapters}</button>
          : q.link && <button type="button" className="btn" onClick={() => onOpen(q.link as Page)}>{t.open[q.link]}</button>}
      </Entry>)}
      {adapters && (topic === "adapters" ? <div className="help-answer"><Adapters/></div>
        : <Entry title={t.topics.adapters} open={opened === t.topics.adapters} onToggle={() => toggle(t.topics.adapters)}><Adapters/></Entry>)}
      {!found.length && !adapters && <p role="status" className="muted">{t.empty}</p>}
    </div>
  </section>;
}
