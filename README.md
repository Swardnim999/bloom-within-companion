# 🌸 Bloom Within

**A gentle, intelligent companion for menstrual health, emotional well-being and everyday self-care.**

Bloom Within is a full-stack, mobile-first wellness application that brings cycle tracking, emotional reflection, personalized nutrition, guided movement and an AI-powered companion into a unified experience.

Designed around empathy, privacy and accessibility, Bloom Within helps users understand their personal wellness patterns and develop sustainable self-care habits.

[Live Application](https://swardnim999-bloom-within-companion.bloom-within-companion.workers.dev)

---

## Project Overview

Many wellness applications treat menstrual tracking, nutrition, exercise and emotional well-being as separate experiences. Bloom Within brings these capabilities together through shared user context and interconnected wellness modules.

The application combines deterministic recommendation algorithms, AI-assisted interactions, persistent cloud storage and local-first data handling to deliver a personalized wellness experience.

---

## Product Showcase

Bloom Within features a calm, mobile-first interface built around soft layered cards, floating glass bottom navigation and clear visual hierarchy, with full **Dark Mode** and **Light Mode** theme support designed for comfortable readability in both low-light and daylight environments.

<table>
  <tr>
    <td align="center" valign="top">
      <a href="docs/screenshots/01-home.png">
        <img src="docs/screenshots/01-home.png" alt="Bloom Within Home Dashboard in Dark Mode displaying daily cycle summary, next period estimate, and mood check-in" width="180" />
      </a>
      <br />
      <strong>Home Dashboard</strong><br />
      <sub>Cycle summary &amp; daily mood check-in</sub>
    </td>
    <td align="center" valign="top">
      <a href="docs/screenshots/02-cycle.png">
        <img src="docs/screenshots/02-cycle.png" alt="Bloom Within Cycle Calendar displaying fertile window progress ring and monthly phase indicators" width="180" />
      </a>
      <br />
      <strong>Cycle Calendar</strong><br />
      <sub>Estimated phase ring &amp; monthly calendar</sub>
    </td>
    <td align="center" valign="top">
      <a href="docs/screenshots/03-move-and-flow.png">
        <img src="docs/screenshots/03-move-and-flow.png" alt="Bloom Within Move &amp; Flow screen displaying symptom check-in and guided Mindful Gentle Walk recommendation" width="180" />
      </a>
      <br />
      <strong>Move &amp; Flow</strong><br />
      <sub>Symptom-aware guided movement</sub>
    </td>
    <td align="center" valign="top">
      <a href="docs/screenshots/04-bloom-companion.png">
        <img src="docs/screenshots/04-bloom-companion.png" alt="Bloom Within AI Companion screen with gentle prompt invitations and conversation composer" width="180" />
      </a>
      <br />
      <strong>Bloom Companion</strong><br />
      <sub>Context-aware AI wellness support</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top">
      <a href="docs/screenshots/05-nourish.png">
        <img src="docs/screenshots/05-nourish.png" alt="Bloom Within Nourish screen displaying dietary preferences, daily nutrition estimate, and breakfast recommendation" width="180" />
      </a>
      <br />
      <strong>Nourish</strong><br />
      <sub>Personalized daily meal guidance</sub>
    </td>
    <td align="center" valign="top">
      <a href="docs/screenshots/06-journal.png">
        <img src="docs/screenshots/06-journal.png" alt="Bloom Within Journal screen featuring emotional mood check-in, reflection banner, and private writing area" width="180" />
      </a>
      <br />
      <strong>Journal</strong><br />
      <sub>Emotional check-in &amp; reflection space</sub>
    </td>
    <td align="center" valign="top">
      <a href="docs/screenshots/07-profile.png">
        <img src="docs/screenshots/07-profile.png" alt="Bloom Within Me sanctuary screen showing profile card, Nourish shortcut, and phase reflection insights" width="180" />
      </a>
      <br />
      <strong>Me &amp; Insights</strong><br />
      <sub>Sanctuary overview &amp; phase patterns</sub>
    </td>
    <td align="center" valign="top">
      <a href="docs/screenshots/08-light-mode.png">
        <img src="docs/screenshots/08-light-mode.png" alt="Bloom Within Home Dashboard in Light Mode demonstrating pastel card contrast and floating bottom navigation" width="180" />
      </a>
      <br />
      <strong>Light Mode</strong><br />
      <sub>Pastel daylight theme &amp; readable cards</sub>
    </td>
  </tr>
</table>

All screenshots showcase fictional demonstration data and do not contain real personal health information.

---

## Key Features

### Cycle Intelligence

- Menstrual cycle tracking and estimated phase identification.
- Interactive cycle calendar and historical daily logs.
- Mood and symptom tracking.
- Phase-aware wellness guidance.
- Personalized cycle affirmations.

### Bloom Companion

- AI-powered conversational wellness companion using Google Gemini.
- Context-aware responses informed by available wellness history.
- Structured read and write actions for supported application features.
- Integrated movement and nutrition recommendations.
- Contextual in-app wellness messages.

### Move & Flow

- Context-aware movement recommendation engine.
- Recommendations based on symptoms, estimated cycle phase, energy levels and activity history.
- Safety filtering and contraindication checks.
- Deterministic ranking and activity repetition reduction.
- Catalogue of 20 guided activities.
- 19 exercise demonstration videos and one instructional infographic.
- Guided exercise timers, completion summaries and persistent session history.

### Nourish

- Personalized meal recommendations.
- Dietary, cuisine and allergy preferences.
- Meal-plan generation and individual meal replacement.
- Nutritional information and appropriate disclosures.
- Persistent user preferences and meal plans.

### Journal & Moments Kept

- Personal journaling and emotional reflection.
- Mood-based journal entries.
- Local-first journal storage.
- Offline creation and deletion of entries.
- Automatic synchronization and cloud reconciliation.
- Paginated journal history.

### Emotional Patterns

- Data-driven wellness insights across estimated menstrual cycle phases.
- Historical mood, symptom, hydration and journaling patterns.
- Completed movement sessions and recorded activity duration.
- Frequently completed activities.
- Honest empty states when sufficient data is unavailable.

### Affirmations

- Shared library of 60 unique curated affirmations across eight categories.
- Daily rotation and interactive refresh controls.
- Cycle-phase-aware affirmation selection.
- Account-scoped, same-day persistence.
- Available across Home, Cycle, Journal and Me.

### Privacy & Accessibility

- Supabase authentication and email verification.
- Password recovery and account management.
- Row-level security for user-owned database records.
- Personal data export and account deletion.
- Dark and light themes.
- Reduced-motion and comfort-mode preferences.
- Background privacy mode.

---

## Technical Architecture

Bloom Within uses a unified full-stack TypeScript architecture powered by TanStack Start.

```text
Mobile-first React interface
          │
    TanStack Router
          │
Application domain logic
   ┌──────┴──────┐
Local stores    TanStack Start
and outboxes    server functions
   │               ├── Gemini API
Supabase           └── Privileged account operations
client
   │
PostgreSQL (Auth and RLS)

Hosting: Cloudflare Workers
Build: Vite + Nitro
```

The application separates presentation, domain logic, persistence and privileged server operations. Client-side synchronization supports responsive interactions, while sensitive credentials and administrative operations remain on the server.

For detailed technical deep dives, see the [`docs/`](./docs/ARCHITECTURE.md) documentation:

- [System Architecture](./docs/ARCHITECTURE.md)
- [Move & Flow Recommendation Engine](./docs/RECOMMENDATION_ENGINE.md)
- [Data Synchronization & Offline Support](./docs/DATA_SYNC.md)
- [Security & Privacy Architecture](./docs/SECURITY.md)
- [Deployment & Operations Guide](./docs/DEPLOYMENT.md)

### Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript |
| Full-stack framework | TanStack Start |
| Routing | TanStack Router |
| Styling | Tailwind CSS 4 |
| Animation | Motion / Framer Motion |
| UI components | Radix UI, Lucide React |
| Data management | TanStack Query, local storage |
| Backend | TanStack Start server functions |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| Artificial intelligence | Google Gemini API |
| Validation | Zod |
| Testing | Bun Test |
| Build tooling | Vite, Nitro |
| Deployment | Cloudflare Workers |

---

## Engineering Highlights

### Local-First Synchronization

The journal synchronization architecture is designed to preserve user entries during intermittent network connectivity.

Key mechanisms include:

- Optimistic local updates.
- Stable client-generated idempotency identifiers.
- Durable, user-scoped synchronization outboxes.
- Idempotent database upserts.
- Persistent deletion tombstones.
- Tombstone-first reconciliation after reconnection.
- Deterministic keyset pagination.
- Protection of local drafts during remote hydration.

### Context-Aware Recommendation Engine

Move & Flow uses a deterministic recommendation engine rather than relying exclusively on an LLM.

The engine evaluates available user context, applies safety and eligibility filters, ranks suitable activities and reduces repetitive recommendations using recent activity history.

Its scoring system incorporates symptom relevance, estimated cycle phase, energy levels and other available recommendation inputs.

A simulation covering 3,600 contexts demonstrated that all 20 catalogue activities could become the top recommendation under appropriate simulated conditions.

This simulation evaluates recommendation behaviour and variety, not clinical effectiveness.

### AI Integration

Bloom Companion combines conversational AI with structured application actions.

The integration separates conversational responses from application-side operations and uses existing wellness data and domain logic to support context-aware interactions.

Gemini credentials remain server-side.

### Security & User Isolation

The application incorporates authenticated server functions, Supabase Row Level Security, account-transition cleanup and user-scoped persistence where implemented.

Account deletion includes removal of associated cloud records and local user data.

These controls are designed to protect user information, but do not constitute an independent security or regulatory compliance certification.

---

## Repository Structure

```text
bloom-within-companion/
├── public/
│   └── move-media/          # Exercise demonstrations
├── src/
│   ├── components/          # Reusable UI components
│   │   ├── move/            # Guided movement interface
│   │   └── ui/              # Shared UI primitives
│   ├── integrations/
│   │   └── supabase/        # Database and auth integration
│   ├── lib/
│   │   ├── api/             # Server functions
│   │   ├── companion/       # AI companion domain logic
│   │   ├── move/            # Movement recommendation engine
│   │   ├── nourish/         # Nutrition domain logic
│   │   ├── affirmations.ts
│   │   ├── emotional-patterns.ts
│   │   └── journal-store.ts
│   ├── routes/              # Application routes
│   ├── server.ts            # Server entry point
│   └── styles.css           # Global design system
├── supabase/
│   └── migrations/          # Database schema migrations
├── docs/                    # Technical documentation
├── roadmap.md
├── package.json
├── vite.config.ts
├── nitro.config.ts
└── README.md
```

---

## Getting Started

### Prerequisites

- Git
- Node.js
- Bun
- A Supabase project
- A Gemini API key for AI companion functionality

Use a separate development Supabase project rather than connecting a new development environment to production user data.

### Installation

```bash
git clone -b bloom-companion-dev https://github.com/Swardnim999/bloom-within-companion.git
cd bloom-within-companion
bun install --frozen-lockfile
```

Repository access is required while the project remains private.

### Environment Configuration

Configure the following environment variables in the appropriate local development environment files (see [`.env.example`](./.env.example)).

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Public Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public Supabase client key |
| `SUPABASE_URL` | Server-side Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Server-side public client key |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged server-only operations |
| `GEMINI_API_KEY` | Server-only Gemini authentication |
| `GEMINI_MODEL` | Optional model configuration |
| `VITE_VAPID_PUBLIC_KEY` | Public push key baked into the client build |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Server Web Push credentials and contact URI. Use separate staging and production pairs |
| `ENABLE_SCHEDULED_NOTIFICATIONS` | Server scheduling switch. Leave off by default |
| `NOTIFICATION_CANARY_MODE` | Explicit true for restricted delivery. Explicit false permits wider delivery to opted-in users. Missing or invalid mode blocks scheduled dispatch in this revision |
| `NOTIFICATION_CANARY_USER_IDS` | Server-only comma-separated test UUIDs required in canary mode |
| `ALLOW_DEV_PUSH_TEST` | Explicit opt-in for development/test runtimes only. Leave unset in production |

Never commit environment files containing credentials. Never expose the Supabase service-role key or Gemini API key through client-side environment variables.

Apply the repository's database migrations to the designated development Supabase project and configure the appropriate authentication redirect URLs.

### Start Development Server

```bash
bun run dev
```

Open the local development URL displayed in the terminal.

---

## Testing & Verification

```bash
# Automated tests
bun test

# TypeScript verification
bun x tsc --noEmit

# Production build
bun run build
```

### Verification history

The December 2026 release at `c9b3903` recorded 2,069 passing tests across 89 files, zero failures, a successful TypeScript check and a successful build. This historical count excludes subsequent changes. Run the commands above for current results.

Physical Android Chrome testing against an isolated build covered a real push, a tap opening Cycle, device opt-out, offline fallback and recovery to the requested route. Installed standalone appearance requires a separate device check.

---

## Deployment

The app uses a Nitro production build on Cloudflare Workers. Use an isolated Supabase project and separate VAPID credentials for testing. Never promote a local preview bundle. Review [the release checklist](./docs/PWA_RELEASE.md) before deploying.

Live application:
https://swardnim999-bloom-within-companion.bloom-within-companion.workers.dev

---

## Current Project Status

**Bloom Within v1.0 — Implemented and deployed**

The current release includes the core wellness modules, AI companion, contextual movement recommendations, persistent user data, offline journal synchronization and account management.

### Known Limitations

- Cycle-phase predictions are estimates rather than clinical measurements.
- Companion conversation history is not retained across page reloads.
- Web Push requires browser support, consent and a registered device. Delivery during a canary is restricted to approved test accounts.
- A service worker caches a static recovery page for failed navigations. A connection is still needed to load the full app. Journal outbox behavior is separate.
- Biometric authentication is unavailable.
- Some recommendation inputs are supported by the engine but not exposed through the current interface.
- Some local caches rely on account-transition cleanup for isolation.
- Journal synchronization has documented retry and cross-tab coordination follow-ups.
- The current release is a mobile-first web application, not a native Android or iOS application.
- Independent privacy, security and wellness-safety reviews are recommended before wider public release.

---

## Future Roadmap

- Enhanced motion design and microinteractions.
- Validate standalone installation across more devices.
- Android application feasibility and development.
- Native haptic feedback and device integration.
- Private beta testing and user feedback.
- Further privacy, accessibility and performance improvements.

See [`roadmap.md`](./roadmap.md) for detailed engineering milestones.

---

## Wellness Disclaimer

Bloom Within is intended for general wellness awareness, personal reflection and self-care.

It is not a medical device and does not provide medical diagnosis, treatment, contraception guidance or clinically validated fertility predictions.

AI-generated guidance and exercise recommendations should not replace advice from qualified healthcare professionals.

---

Built with care, curiosity and a belief that wellness should feel personal.

Bloom at your own pace. 🌸
