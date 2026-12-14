import { cva } from "class-variance-authority";
import { MOTION_CONTENT_SWAP_CLASS_NAME, MOTION_DATA_PHASE_ATTRIBUTE, MOTION_PHASE_ENTERING } from "@/constants/motion";
import { SurfaceCard } from "@/design-system";

const settingsErrorCardVariants = cva("", {
  variants: {
    animate: {
      true: MOTION_CONTENT_SWAP_CLASS_NAME,
    },
  },
});

type SettingsErrorCardProps = {
  message: string;
  ariaLive?: "assertive";
  animate?: boolean;
};

export function SettingsErrorCard({ message, ariaLive, animate }: SettingsErrorCardProps) {
  return (
    <SurfaceCard
      {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: animate ? MOTION_PHASE_ENTERING : undefined }}
      className={settingsErrorCardVariants({ animate })}
      variant="info"
      tone="danger"
      padding="compact"
      role="alert"
      aria-live={ariaLive}
    >
      <p className="text-sm leading-[1.5]">{message}</p>
    </SurfaceCard>
  );
}
