import { notFound } from "next/navigation";
import WrappedStory from "@/components/dashboard/WrappedStory";
import "../../dashboard-v2/wrapped/wrapped.css";

export default function WrappedPreview() {
  if(process.env.NODE_ENV !== "development") notFound();
  return <WrappedStory data={{days:38,streak:8,notes:12,xp:290,months:[0,1,2,4,0,1,2,2,4,6,8,8],topics:[["Astronomi",5],["Fisika",4],["Geografi",3]],features:[["Kuis",15],["Catatan",12]]}}/>;
}