import { useRouter } from "expo-router";
import { WardrobeGate } from "../components/WardrobeGate";
import { useDayContext } from "../data/useDayContext";
import { useWardrobe } from "../data/WardrobeProvider";
import { sessionUserId, useSession } from "../features/auth/SessionProvider";
import { StyleView } from "../features/style/StyleView";

/**
 * "Your style": the taste questionnaire (DESIGN.md "שלב 5.14"). Above the tabs, like Insights; reached from the
 * profile's "הסטייל שלך" row. The duels are built from the shared wardrobe and today's forecast, so it waits for both.
 */
export default function StyleScreen() {
  const router = useRouter();
  const wardrobe = useWardrobe();
  const day = useDayContext();
  const userId = sessionUserId(useSession());
  // A deep link to /style has no history, so back would do nothing; Profile is where the row lives.
  const back = () => (router.canGoBack() ? router.back() : router.replace("/profile"));
  if (wardrobe.status !== "ready") return <WardrobeGate state={wardrobe} />;
  if (!day || !userId) return <WardrobeGate state={{ status: "loading" }} />;
  return <StyleView userId={userId} items={wardrobe.items} pairWeights={wardrobe.pairWeights} date={day.date} weather={day.weather} onBack={back} />;
}
