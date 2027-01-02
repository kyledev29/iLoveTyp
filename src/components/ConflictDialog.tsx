import { useState } from "react";
import { useI18n } from "../i18n";
import type { Conflict, ConflictAction } from "../project/conflicts";
import { Dialog } from "./Dialog";
import { Button } from "./ui";

export function ConflictDialog({ conflict, onAnswer }: { conflict: Conflict; onAnswer: (a: { action: ConflictAction; all: boolean } | null) => void }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const answer = (action: ConflictAction) => onAnswer({ action, all });
  const { path, kind, canReplace, total, remaining } = conflict;
  return (
    <Dialog title={t("editor.conflict.title")} onClose={() => onAnswer(null)} footer={<>
      <Button variant="ghost" onClick={() => onAnswer(null)}>{t("common.cancel")}</Button>
      {total > 1 && <Button variant="ghost" onClick={() => answer("skip")}>{t("editor.conflict.skip")}</Button>}
      <Button autoFocus variant="primary" onClick={() => answer("keep")}>{t("editor.conflict.keep")}</Button>
      {canReplace && <Button variant="danger" onClick={() => answer("replace")}>{t("editor.conflict.replace")}</Button>}
    </>}>
      <p className="break-words text-sm">{t(kind === "dir" ? "editor.conflict.folder" : "editor.conflict.file", { name: path })}</p>
      {canReplace && <p className="mt-2 text-sm text-muted">{t(kind === "dir" ? "editor.conflict.folderWarning" : "editor.conflict.fileWarning")}</p>}
      {remaining > 0 && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          {t("editor.conflict.applyAll", { count: remaining })}
        </label>
      )}
    </Dialog>
  );
}
