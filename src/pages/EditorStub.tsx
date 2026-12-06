import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useI18n } from "../i18n";
import { getProject, type Project } from "../storage/db";
import { navigate } from "../router";
import { Button } from "../components/ui";

export default function EditorStub({ id }: { id: string }) {
  const { t } = useI18n();
  const [project, setProject] = useState<Project | null | undefined>(undefined);

  useEffect(() => {
    getProject(id).then((p) => setProject(p ?? null), () => setProject(null));
  }, [id]);

  if (project === undefined) return null;
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">{project ? t("project.stubTitle") : t("project.notFound")}</h1>
      {project && <p className="max-w-md text-muted">{t("project.stubBody", { name: project.name })}</p>}
      <Button className="mt-3" onClick={() => navigate("/")}>
        <ArrowLeft size={16} /> {t("project.backToDashboard")}
      </Button>
    </main>
  );
}
