import { useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { adapterReports, help, questions } from "../locales/en/help";

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function HelpPage() {
  const [query, setQuery] = useState("");
  const terms = normalize(query).split(" ");
  function matches(text: string) {
    const searchable = normalize(text);
    return terms.every(term => searchable.includes(term));
  }

  const reports = adapterReports.filter(row =>
    matches([help.adapter, help.rate, row.model, row.vehicle, row.rate].join(" ")));
  const entries = questions.filter(({ question, answer, keywords }) =>
    matches([question, answer, keywords].join(" ")));

  return (
    <section className="help-page">
      <div className="row">
        <h1>{help.title}</h1>
        <label>
          <Search size={16} aria-hidden="true"/>
          <input type="search" aria-label={help.search} placeholder={help.search}
            value={query} onChange={event => setQuery(event.target.value)}/>
        </label>
      </div>
      {reports.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th scope="col">{help.adapter}</th><th scope="col">{help.vehicle}</th><th scope="col">{help.rate}</th></tr>
            </thead>
            <tbody>
              {reports.map(row => (
                <tr key={row.model + row.vehicle}>
                  <td>{row.model}</td>
                  <td>{row.vehicle}</td>
                  <td>{row.rate}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">{help.reportNote}</p>
        </div>
      )}
      {entries.length > 0 && (
        <div>
          <h2>{help.faq}</h2>
          {entries.map(item => (
            <details key={item.question} open={item === questions[0] || entries.length === 1}>
              <summary>{item.question}<ChevronDown size={16} aria-hidden="true"/></summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      )}
      {!entries.length && !reports.length && (
        <div role="status" className="row">
          <span>{help.empty}</span>
          <button className="btn btn-sm" onClick={() => setQuery("")}>{help.clear}</button>
        </div>
      )}
    </section>
  );
}
