import { useRef } from "react";

interface Props { tone: "warn" | "err"; text: string | null | undefined }

/** A message that slides in and out, so that the page below changes its size smoothly. */
export function SlideAlert({ tone, text }: Props) {
  // The text stays in the box until the box is closed.
  const last = useRef("");
  if (text) last.current = text;
  return <div className={`slide-alert${text ? " open" : ""}`} role={tone === "err" ? "alert" : "status"}>
    <div><div className={`alert ${tone}`}>{last.current}</div></div>
  </div>;
}
