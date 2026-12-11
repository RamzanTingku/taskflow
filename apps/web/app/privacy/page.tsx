import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Privacy · TaskFlow" };

export default function PrivacyPage() {
  return (
    <LegalPage tag="TaskFlow / privacy" title="Privacy policy" updated="11 December 2026">
      <p>
        TaskFlow is a portfolio project by{" "}
        <a href="https://github.com/RamzanTingku" rel="noreferrer">
          RamzanTingku
        </a>
        : a working Kanban app that shows how it&apos;s built. This page says what it stores about you and why. In short: only what the app needs to work. No
        ads, no tracking, nothing sold.
      </p>

      <h2>What TaskFlow stores</h2>
      <ul>
        <li>
          <b>Your account:</b> name, email address, and either a password (stored only as a one-way hash) or, if you use Google, your Google account ID and
          profile photo address.
        </li>
        <li>
          <b>What you create:</b> organisations, projects, tickets, comments and files you attach, and who in your team can see them.
        </li>
        <li>
          <b>Sign-in sessions:</b> when each started and was last used, and your browser and device type (e.g. &quot;Chrome · macOS&quot;), so you can see and
          end them under Account &amp; security.
        </li>
        <li>
          <b>Notifications:</b> in-app notifications, and a push subscription for your browser or phone if you turn push notifications on.
        </li>
      </ul>

      <h2>Signing in with Google</h2>
      <p>
        If you choose Continue with Google, Google shares your name, email address (and whether Google has verified it), profile photo and account ID.
        TaskFlow uses them only to create or sign in to your account. It never sees your Google password and has no access to your Gmail, Drive, contacts or
        anything else.
      </p>

      <h2>How it&apos;s used</h2>
      <ul>
        <li>To sign you in and keep your account secure.</li>
        <li>To show your work to the people you share it with.</li>
        <li>To send account emails: confirming your address, password resets, and invitations from your team. No newsletters or marketing.</li>
      </ul>
      <p>
        There are no analytics, advertising or tracking cookies. Your sign-in is kept in your browser&apos;s local storage so you stay signed in.
      </p>

      <h2>Who processes it</h2>
      <p>TaskFlow runs on these services, which handle data only to provide them:</p>
      <ul>
        <li>Vercel: hosts the website.</li>
        <li>Render: runs the server (United States, Oregon).</li>
        <li>Neon: stores the database, including attached files (United States, Oregon).</li>
        <li>Brevo: delivers account emails.</li>
        <li>Google: sign-in, only if you choose it.</li>
      </ul>

      <h2>The demo</h2>
      <p>
        The &quot;Enter the demo&quot; account is shared by every visitor and reset every night, so don&apos;t put anything personal in it.
      </p>

      <h2>Deleting your data</h2>
      <p>
        You can delete your account at any time under Account &amp; security. That removes your account, sessions, comments, uploaded files, invitations and
        notifications. Tickets you created stay with your team, without your name. Copies in the database provider&apos;s short-term restore history expire on their own.
      </p>

      <h2>Questions</h2>
      <p>
        Contact the developer through{" "}
        <a href="https://github.com/RamzanTingku" rel="noreferrer">
          github.com/RamzanTingku
        </a>
        .
      </p>
    </LegalPage>
  );
}
