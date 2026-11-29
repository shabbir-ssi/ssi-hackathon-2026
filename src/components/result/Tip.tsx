import { InfoTip } from "@/components/ui/InfoTip";
import { TIP_TOPICS, TIPS, type TipId } from "./tooltips";

/** A result-screen tooltip by its stable id; the text lives in tooltips.ts. */
export function Tip({ id }: { id: TipId }) {
  return <InfoTip label={`About ${TIP_TOPICS[id]}`} text={TIPS[id]} />;
}
