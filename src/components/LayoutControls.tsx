import { useState, type FormEvent } from "react";
import { Check, ChevronDown, Copy, Gamepad2, Pencil, Plus, Trash2 } from "lucide-react";
import { copyName, type Layouts } from "../layouts";
import { layouts as t } from "../locales/en/layouts";
import { Dialog } from "./Dialog";
import { Menu } from "./Menu";

type Action = "new" | "duplicate" | "rename" | "delete";

function LayoutDialog({ action, layouts, onClose }: { action: Action; layouts: Layouts; onClose: () => void }) {
  // The dialog acts on the layout that was open when the user selected the button.
  const [layout] = useState(layouts.current!);
  const [name, setName] = useState(action === "duplicate" ? copyName(layout.name, layouts.all) : action === "rename" ? layout.name : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const title = { new: t.new, duplicate: t.duplicateTitle(layout.name), rename: t.renameTitle, delete: t.deleteTitle(layout.name) }[action];
  const confirm = { new: t.create, duplicate: t.duplicate, rename: t.save, delete: t.delete }[action];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (action === "delete") await layouts.remove(layout);
      else if (action === "rename") await layouts.rename(layout, name);
      else await layouts.create(name, action === "duplicate" ? layout : undefined);
      onClose();
    } catch (reason) {
      setError(String(reason));
      setBusy(false);
    }
  };

  return (
    <Dialog label={title} onClose={onClose}>
      <form onSubmit={submit}>
        <h2>{title}</h2>
        {action === "delete" ? <p>{t.deleteText}</p> :
          <input type="text" autoFocus aria-label={t.name} aria-invalid={!!error} placeholder={action === "new" ? t.newHint : undefined}
            maxLength={40} value={name} onFocus={e => e.target.select()}
            onChange={e => { setName(e.target.value); setError(""); }}/>}
        {error && <p role="alert" className="error-text">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
          <button type="submit" className={`btn ${action === "delete" ? "btn-stop" : "btn-primary"}`} disabled={busy}>
            {action === "delete" && <Trash2 size={17}/>}{confirm}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** The layout in use, with a list to change it. */
export function LayoutPicker({ layouts, onNew }: { layouts: Layouts; onNew?: () => void }) {
  const name = layouts.current?.name ?? "";
  return (
    <Menu className="layout-picker" label={t.choose(name)}
      button={<>{onNew && <Gamepad2 size={17}/>}<span>{name}</span><ChevronDown size={17}/></>}>
      {close => <>
        <div className="menu-scroll">
          {layouts.all.map(l => <button key={l.id} type="button" role="menuitem" onClick={() => { layouts.select(l.id); close(); }}>
            <span>{l.name}</span>{l.id === layouts.current?.id && <Check size={17}/>}
          </button>)}
        </div>
        {onNew && <button type="button" role="menuitem" className="separate" onClick={() => { close(); onNew(); }}><Plus size={17}/><span>{t.new}</span></button>}
      </>}
    </Menu>
  );
}

/** The picker of the Dashboard. It can also add a layout. */
export function LayoutMenu({ layouts }: { layouts: Layouts }) {
  const [adding, setAdding] = useState(false);
  if (!layouts.current) return null;
  return <>
    <LayoutPicker layouts={layouts} onNew={() => setAdding(true)}/>
    {adding && <LayoutDialog action="new" layouts={layouts} onClose={() => setAdding(false)}/>}
  </>;
}

/** The picker of the Controls page, with a button for each action. */
export function LayoutHeader({ layouts }: { layouts: Layouts }) {
  const [action, setAction] = useState<Action>();
  const buttons = [
    ["new", Plus, t.newShort], ["duplicate", Copy, t.duplicate], ["rename", Pencil, t.rename], ["delete", Trash2, t.delete],
  ] as const;
  return (
    <div className="layout-header">
      <LayoutPicker layouts={layouts}/>
      <div className="layout-actions">
        {buttons.map(([id, Icon, name]) => <button key={id} type="button" disabled={id === "delete" && layouts.all.length < 2}
          onClick={() => setAction(id)}><Icon size={17}/>{name}</button>)}
      </div>
      {action && <LayoutDialog action={action} layouts={layouts} onClose={() => setAction(undefined)}/>}
    </div>
  );
}
