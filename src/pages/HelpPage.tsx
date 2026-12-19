import { memo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { adapterReports } from "../adapterReports";
import { help, questions } from "../locales/en/help";

const sections = ["faq", "adapters"] as const;
export type HelpSection = typeof sections[number];

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function searchTerms(query: string) {
  const terms = normalize(query).split(" ");
  return (text: string) => {
    const searchable = normalize(text);
    return terms.every(term => searchable.includes(term));
  };
}

function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label>
      <Search size={16} aria-hidden="true"/>
      <input type="search" aria-label={label} placeholder={label}
        value={value} onChange={event => onChange(event.target.value)}/>
    </label>
  );
}

function FAQ() {
  const [query, setQuery] = useState("");
  const matches = searchTerms(query);
  const entries = questions.filter(({ question, answer, keywords }) =>
    matches([question, answer, keywords].join(" ")));

  return (
    <>
      <SearchBox label={help.search} value={query} onChange={setQuery}/>
      {entries.length ? (
        <div>
          {entries.map(item => (
            <details key={item.question} open={entries.length === 1}>
              <summary>{item.question}<ChevronDown size={16} aria-hidden="true"/></summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      ) : (
        <div role="status" className="row">
          <span>{help.empty}</span>
          <button className="btn btn-sm" onClick={() => setQuery("")}>{help.clear}</button>
        </div>
      )}
    </>
  );
}

const pageSize = 8;
const connections = [...new Set(adapterReports.map(row => row.connection))];
const catalog = adapterReports.map(row => ({
  ...row,
  rate: row.rateHz ? help.rateValue(row.rateHz, row.estimated) : help.noRate,
}));

function AdapterCatalog() {
  const [query, setQuery] = useState("");
  const [connection, setConnection] = useState("");
  const [page, setPage] = useState(0);
  const matches = searchTerms(query);
  const reports = catalog.filter(row => (!connection || row.connection === connection) &&
    matches([row.model, help.connections[row.connection], row.vehicle, row.rate].join(" ")));
  const start = page * pageSize;
  const rows = reports.slice(start, start + pageSize);

  return (
    <>
      <div className="row adapter-filters">
        <SearchBox label={help.searchAdapters} value={query} onChange={value => {
          setQuery(value);
          setPage(0);
        }}/>
        {connections.length > 1 && (
          <select aria-label={help.connection} value={connection} onChange={event => {
            setConnection(event.target.value);
            setPage(0);
          }}>
            <option value="">{help.allConnections}</option>
            {connections.map(key => <option key={key} value={key}>{help.connections[key]}</option>)}
          </select>
        )}
        {reports.length > pageSize && (
          <div className="row adapter-pages">
            <span role="status">{help.range(start + 1, start + rows.length, reports.length)}</span>
            <button className="btn btn-sm" aria-label={help.previous} title={help.previous}
              disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft size={16}/></button>
            <button className="btn btn-sm" aria-label={help.next} title={help.next}
              disabled={start + pageSize >= reports.length} onClick={() => setPage(page + 1)}><ChevronRight size={16}/></button>
          </div>
        )}
      </div>
      {reports.length ? (
        <div className="table-wrap">
          <table className="table" aria-label={help.adapters}>
            <thead>
              <tr>
                <th scope="col">{help.adapter}</th>
                <th scope="col">{help.connection}</th>
                <th scope="col">{help.vehicle}</th>
                <th scope="col">{help.rate}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={`${row.model}/${row.connection}/${row.vehicle}`}>
                  <td>{row.model}</td>
                  <td>{help.connections[row.connection]}</td>
                  <td>{row.vehicle}</td>
                  <td>{row.rate}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">{help.reportNote}</p>
        </div>
      ) : (
        <div role="status" className="row">
          <span>{help.noAdapters}</span>
          <button className="btn btn-sm" onClick={() => {
            setQuery("");
            setConnection("");
            setPage(0);
          }}>{help.reset}</button>
        </div>
      )}
    </>
  );
}

interface Props {
  section: HelpSection;
  onSelect: (section: HelpSection) => void;
}

export const HelpPage = memo(function HelpPage({ section, onSelect }: Props) {
  return (
    <section className="help-page">
      <h1>{help.title}</h1>
      <div className="help-tabs" role="tablist" aria-label={help.title}>
        {sections.map((key, index) => (
          <button type="button" key={key} id={`tab-${key}`} role="tab" aria-selected={section === key}
            aria-controls={`panel-${key}`} tabIndex={section === key ? 0 : -1}
            onClick={() => onSelect(key)}
            onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? 0 : event.key === "End" ? sections.length - 1
                : (index + (event.key === "ArrowRight" ? 1 : -1) + sections.length) % sections.length;
              onSelect(sections[next]);
              document.getElementById(`tab-${sections[next]}`)?.focus();
            }}>
            {help[key]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="panel-faq" aria-labelledby="tab-faq" hidden={section !== "faq"}>
        <FAQ/>
      </div>
      <div role="tabpanel" id="panel-adapters" aria-labelledby="tab-adapters" hidden={section !== "adapters"}>
        <AdapterCatalog/>
      </div>
    </section>
  );
});
