import { Redirect } from "expo-router";
import { session } from "@/lib/api";

export default function Index() {
  return <Redirect href={session.get() ? "/boards" : "/login"} />;
}
