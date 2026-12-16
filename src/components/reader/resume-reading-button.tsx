import { useTranslation } from "react-i18next";
import { useResumeReading } from "./hooks/sidebar/use-resume-reading";
import type { SidebarDensity } from "./sidebar-density";
import { SidebarNavButton } from "./sidebar-nav-button";

export function ResumeReadingButton({ density }: { density?: SidebarDensity }) {
  const { t } = useTranslation("sidebar");
  const resume = useResumeReading();
  if (!resume) return null;
  return (
    <SidebarNavButton
      registerSidebarNavigationTarget={false}
      density={density}
      onClick={resume.resume}
      aria-busy={resume.busy}
      className="rounded-lg shadow-none"
    >
      <span className="font-semibold tracking-[-0.01em]">{t(resume.busy ? "resume_loading" : "resume_reading")}</span>
    </SidebarNavButton>
  );
}
