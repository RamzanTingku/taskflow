import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Terms · TaskFlow" };

export default function TermsPage() {
  return (
    <LegalPage tag="TaskFlow / terms" title="Terms of use" updated="11 December 2026">
      <p>
        TaskFlow is a free portfolio project by{" "}
        <a href="https://github.com/RamzanTingku" rel="noreferrer">
          RamzanTingku
        </a>
        , built to demonstrate a real-time team Kanban app. By using it you agree to the following.
      </p>

      <h2>It&apos;s a demo</h2>
      <ul>
        <li>TaskFlow is provided as is, without any warranty. It may be slow, unavailable, changed or shut down at any time.</li>
        <li>The server runs on a free plan that sleeps when idle, so the first visit can take up to a minute.</li>
        <li>The shared demo account is reset every night.</li>
        <li>Don&apos;t rely on it for important work, and keep your own copy of anything you need.</li>
      </ul>

      <h2>Your account and content</h2>
      <ul>
        <li>You&apos;re responsible for what you post. Your content stays yours.</li>
        <li>Don&apos;t upload anything illegal, harmful or that you don&apos;t have the right to share, and don&apos;t put sensitive personal data in it.</li>
        <li>Don&apos;t try to break, overload or get around the app&apos;s security, or use it to send spam.</li>
        <li>Accounts or content that break these rules may be removed.</li>
      </ul>

      <h2>Privacy</h2>
      <p>
        What TaskFlow stores and why is described in the <Link href="/privacy">privacy policy</Link>.
      </p>

      <h2>Contact</h2>
      <p>
        <a href="https://github.com/RamzanTingku" rel="noreferrer">
          github.com/RamzanTingku
        </a>
      </p>
    </LegalPage>
  );
}
