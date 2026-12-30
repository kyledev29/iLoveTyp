import { useEffect, useState } from "react";
import { getProject, onLibraryChanged } from "../storage/db";
import { resumeConversions, useConversions } from "../project/conversion";
import { useI18n } from "../i18n";
import { navigate } from "../router";
import Editor from "../pages/Editor";
import { ProgressRing } from "./ProgressRing";
import { Button } from "./ui";

/** Keeps the editor closed (also for a typed or bookmarked address) until an import has finished. */
export default function ProjectGate({ id }: { id: string }) {
  const { t } = useI18n();
  const job = useConversions().jobs[id];
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    // Once open, stay open. A missing project is the editor's business.
    const check = () => void getProject(id).then((p) => { if (!cancelled && !p?.conversion) setReady(true); }, () => setReady(true));
    check();
    const off = onLibraryChanged(check);
    return () => { cancelled = true; off(); };
  }, [id]);

  if (ready) return <Editor id={id} />;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <ProgressRing value={job?.progress ?? null} failed={job?.failed} label={t("project.converting")} />
      <p className="font-medium">{job?.failed ? t("project.retryConvert") : t("dashboard.convertingTitle")}</p>
      <p className="max-w-sm text-sm text-muted">{t("dashboard.convertingBody")}</p>
      <div className="flex gap-2">
        {job?.failed && <Button onClick={() => void resumeConversions()}>{t("project.retryConvert")}</Button>}
        <Button onClick={() => navigate("/")}>{t("dashboard.myProjects")}</Button>
      </div>
    </div>
  );
}
