# Next Release — v2 Draft Notes

Running draft of unreleased, customer-facing changes for the CommunityEvents
v2 rewrite. Separate from `docs/NEXT_RELEASE.md` (v1/dinnerbears — frozen,
no further v1 releases planned before 2.0) so the two don't mix. Appended to
automatically by `/v2-done` when a v2 item wraps, and by hand for ad hoc v2
work in between. There is no `/v2-release` yet — Rob will trim this down
into the actual 2.0 release copy by hand when that cutover happens.

> **Never name a contributor in this file.**
>
> This text is imported by `release-notes-importer.service` into **every**
> deployment, keyed by version — one blob of markdown, identical in every
> community. A name written here is therefore fixed copy naming one community's
> member to all the others, which is exactly the disclosure `system_reports` is
> careful about everywhere else.
>
> Thanks are **data, not prose**: mark the report `shipped` with that version
> (`PATCH /system/bugs/:id`), and each community renders its own line from the
> link — the contributor by name at home, "a community member" everywhere else.
> Nothing in the build enforces this, so it is a rule rather than a guard.

---

## Platform / data layer

**Rebuilt on a new data layer.** The application's database access has been
completely rewritten. This is invisible from the outside — the same pages,
the same data — but it's the foundation the multi-community work is built on,
and nothing else could start until it was done.

Two things that were quietly wrong are now right:

- **Event and dinner times are handled correctly regardless of server
  timezone.** Previously the way dates came back from the database depended on
  the server's own clock settings, which could shift displayed times.
- **Restaurant contact details and internal moderator notes are properly
  hidden** from ordinary members. They were always meant to be admin-only.

**Installing a new community instance is simpler.** Setting up a fresh
instance is now three clear steps — create the database structure, load the
starting data, then configure the instance — replacing a long chain of
incremental upgrade steps accumulated over the life of v1.

---

## Reliability

**Several pages that had stopped working are fixed.** The rebuilt data layer
introduced a handful of faults that were invisible until a proper test suite
existed to find them:

- **The leaderboard and the member directory** were returning errors instead
  of loading.
- **The admin audit log's member search** failed on every search.
- **Event dates and times displayed incorrectly** — an event could show on the
  wrong day, and the time was wrong when creating a new event.
- **Posting or editing an announcement, a feedback reply or a release note**
  failed.
- **Removing a points entry** could error instead of quietly doing nothing when
  the entry had already been removed.

**Three member avatars no longer appear broken.** The BBQ, DJ and NASCAR bears
pointed at filenames that did not exist on the server.

**Setup problems now explain themselves.** When location search is
unconfigured, it says so in the logs instead of silently returning no results —
previously an instance missing its Google Places key looked exactly like a
search that simply found nothing. Two required settings that the setup guide
never mentioned are now documented.

---

## Multi-community groundwork

**Communities are now a thing the system knows about.** A new `tenants` table
records each community — its web address, its status, and which one is the
root. Nothing visible changes yet: the current site is simply registered as its
own root community, and every page behaves exactly as before. This is the
record everything else in the multi-community work hangs off, and it had to
exist before a single page could be scoped to a community.

Two properties are enforced by the database rather than by convention, because
getting either wrong would be a security problem rather than a bug:

- **There can only ever be one root community.** An admin of the root community
  is the system administrator, so a second one would silently mean a second
  system administrator.
- **`www.example.com` and `example.com` are the same community, always.** The
  address is stored in one canonical form, so the two can never drift into
  separate records with separate data.

**Setting up an instance got simpler, not harder.** The root community's
address is taken from the instance's own URL, so there is no new setting to
configure — a staging and a production instance still differ by exactly one
value, as they always have.

## Reliability

**Scheduled background work no longer stops on a vanished record.** The email
dispatcher processes a batch of queued messages, and a message cancelled or
cleaned up mid-batch would cause the run to fail rather than skip it. The same
applied to the inactivity sweep, and to cancelling an already-cancelled email
from the admin queue.

---

## Community web addresses

**The site now works out which community you're asking for from the web
address you used.** Every page request is matched to a community before
anything loads. Nothing changes for an existing visitor — the current site is
its own community and behaves exactly as it always has — but this is the piece
that makes one installation able to serve several communities instead of
running a separate copy of everything for each one.

**`www.example.com` and `example.com` are always the same community.** They
share one address record, so there is no way for the two forms to end up as
separate communities with separate members and events.

**A web address with no community on it now gets a real page.** Previously an
unrecognised address would have loaded a half-working site with no name, no
branding and nothing on it. It now shows a short "Welcome to Community Events"
page explaining that there's no community at that address and suggesting the
visitor check the address they used. Mistyped addresses and old links are the
normal way people arrive at one of these, so it reads as an explanation rather
than an error.

**A community can be taken offline temporarily.** Suspending one shows visitors
a "temporarily unavailable" message instead of the site, and it comes back
exactly as it was when un-suspended.

**A half-finished installation now says so.** If an instance's database is
created but the final setup step was never run, every page used to look like a
wrong web address. It now reports that setup is unfinished, and says so in the
server logs too, so the person installing it is pointed at the actual problem
instead of hunting for a DNS mistake.

**The status check reports which community answered.** The existing health
check now also says whether the address it was reached on matched a community.
For anyone running an instance, a single check now distinguishes "the server is
fine, that address is wrong" from "this instance was never finished" — the two
setup problems that otherwise look identical from outside.

---

## Community data separation

**Each community's data is now genuinely its own.** Events, restaurants,
RSVPs, comments, announcements, invites, photos, ratings, points, badges,
notifications and feedback all belong to a specific community, and one
community can never see or change another's — even when someone asks for a
record by a number that really exists somewhere else. Requesting another
community's event returns "not found" rather than the event.

This is what makes a single installation able to host more than one community
safely. Previously that took a separate copy of the whole application and its
own database per city.

**It's enforced in one place rather than remembered everywhere.** Rather than
asking every part of the application to filter by community and hoping none of
them forgets, the separation is applied automatically at the data layer, which
every part of the application goes through. Code that forgets to filter is the
kind of mistake that quietly returns *more* than it should, so it can't be left
to individual pages to get right.

**It fails safe.** If anything ever asks for community-owned data without
knowing which community it's for, the request is refused rather than answered
with everything. Scheduled background jobs that legitimately work across all
communities — sending queued email, reminders, account cleanup — say so
explicitly.

**Two long-standing correctness bugs fixed along the way.** Earning a badge or
a point in one community used to be able to silently block the identical award
in another, because those records were keyed in a way that didn't account for
communities existing. The same person can now earn the same badge in each
community they belong to.

**A fix for administrator activity records.** Nightly account-cleanup was
failing to write its entry to the administrator activity log. The work itself
completed, but the record of it was being dropped.

## Setting up and populating an instance

**New communities can be added from the command line.** An operator can add a
community to a running installation, with its web address handled the same way
the application resolves visitors' addresses — so a community added this way
resolves exactly as expected rather than by a slightly different rule.

**Optional automatic setup on first start.** A brand-new installation can now
seed its reference data and create its first community and administrator by
itself, rather than requiring two manual steps. It's off by default and only
ever acts on a genuinely empty installation, so restarting an existing
instance never re-runs setup or overwrites settings an administrator has since
changed.

**Sample data for evaluating an instance.** A new command fills a community
with realistic members, restaurants, past events, attendance and reviews, so
the member directory, leaderboard and ratings pages can be judged with
something in them. Intended for demonstration and test installations, and it
refuses to run unless the operator names the database it is being pointed at.

---

## Accounts belong to a community

**Your account now belongs to the community you joined.** Signing in resolves
against the community whose web address you used, so the same email address can
hold a separate, independent account in each community — one for the group you
attend on Tuesdays, another for the one you joined in a different city, with
their own profiles, points and history. Previously an address could exist only
once across the whole installation.

**Staying signed in to one community no longer signs you in to another.** Your
session belongs to the exact web address that issued it. Signing out of one
community, or having your session expire there, leaves the others alone.

**Signing in with an email address and password works everywhere.** Signing in
with Google currently works on the main community only; the others offer email
and password until that is finished.

---

## Contact addresses per community

**Each community controls the addresses its email and calendar entries come
from.** The reply-to address shown to members, the organiser address on calendar
subscriptions, and the sender on event invitations can each be set in Site
Settings, so a community's mail carries its own identity rather than the
installation's.

Left blank, each of these carries on exactly as before — a community that never
opens the page sees no change. A community that receives mail on a domain of its
own can name it, and the rest follow from it automatically.

---

## Running several communities

**Communities are managed from one screen.** An operator running more than one
community can see all of them in one place, with the number of members, events
and restaurants in each, and can add, edit, suspend or restore any of them.

**A new community arrives ready to use.** Creating one now sets up its first
administrator at the same time, so somebody can sign in and start inviting
members immediately. Previously a newly created community had no way in at all —
joining required an invitation, and invitations required an existing member.

**People inside a community can be managed from outside it.** An operator can
list a community's members, change roles, suspend or restore an account, and set
a password. This exists for the case that used to be unrecoverable: a community
whose only administrator has left or forgotten their password, whose own
administration pages nobody can reach.

**Communities can be removed.** Deleting one permanently removes it and
everything in it, so it takes three deliberate steps: the community must already
be suspended, the operator retypes its web address, and the confirmation states
exactly how many members, events and restaurants are about to be destroyed.
Suspending remains the ordinary way to take a community offline — immediate,
reversible, and it deletes nothing.

---

## Administration

**Clearer separation between running a community and running the
installation.** Administering a community and administering the whole
installation are now distinct roles. A community's administrator manages that
community; only the installation's operator manages the registry of communities,
and only from the main community's address.

**Settings pages read correctly again.** Explanatory text under the fields on
the community setup form was overlapping the fields beneath it.

---

## Stored credentials

**Every credential in the database is encrypted.** Provider API keys, each
community's own third-party keys, and the sign-in credentials a community will
supply for Google and Facebook are all stored encrypted rather than as readable
text. A copy of the database is no longer a copy of the credentials in it.

**The encryption key is never stored alongside what it protects.** It lives with
the installation's start-up settings, not in the database, because a backup
holding both would be a backup of the plain values. A brand-new installation
generates its own key on first start and says, loudly, that it needs backing up.

**The installation refuses to start rather than run half-readable.** If it is
given a key that cannot read what is already stored, it stops and names the key
it needs, instead of starting up healthy and then failing at the moment somebody
sends an email or looks up an address.

**Changing the key costs nothing and loses nothing.** The old key is kept for
reading while a background task moves every stored value onto the new one, with
the installation serving normally throughout. Losing the key entirely is the
one unrecoverable case, so clearing out the unreadable values is a separate,
explicitly destructive step that makes the operator type a confirmation phrase.

**A stored credential is never sent back out.** Administration pages report
whether a key is set, never what it is — so a credential cannot end up in a
browser cache, a proxy log or a screenshot.

## Per-community API keys

**Three services can now be paid for by the community that uses them.** Address
lookup, place details and the assisted description writer each accept a key per
community, set on a new API Keys page. Usage is billed to whoever owns the key.
A community that sets none keeps working on the installation's own key, so
nothing changes for an existing setup until somebody chooses otherwise.

## Invitations

**An invitation is no longer discarded when the browser is already signed in.**
Opening an invite link while signed in used to bounce to the profile page with
the invitation silently dropped — the same link worked in a private window,
which made it look like a broken invitation rather than a signed-in browser.
It now says which account is signed in and offers to sign out and continue, with
the invitation intact.

**Invitation email describes the community that sent it.** The wording claimed
its recipients love good food and great company, which was true of one community
and an assumption about every other. It now carries the community's own tagline,
and nothing at all when that is blank.

## Terms and privacy

**Every community starts with a Terms of Service and a Privacy Policy.** A newly
created community had neither, so both pages appeared with a heading and nothing
under them — which reads as finished rather than missing. Each community now
starts from the platform's own documents, with its name and contact address
filled in as the pages are served, so renaming a community keeps them correct.

**Administrators are asked to read them.** Because the starter documents look
finished, nothing would otherwise prompt anyone to check them. A notice appears
for a community's administrators until somebody confirms the two documents, and
a single button restores the starter copy if a community wants to begin again.

## Email per community

**Each community sends its own email, under its own name.** A community can now
hold its own email provider account, its own From address and its own daily
allowance, set at Administration → Email. Mail from one community no longer
leaves under another's name, and a community that sets nothing keeps sending
exactly as before, on the deployment's own account.

**One community's administrator can no longer change another's.** The email
settings were previously a single set shared by the whole deployment, so an
administrator of any community could rewrite the sending credentials and From
identity that every other community sent under — usually without realising it.
Those settings now belong to the community being administered.

**Bounce handling is set up with one button.** Telling a provider where to
report bounces and unsubscribes used to be a manual step with a shared password
copied by hand. A community's connection is now registered for it, its
credential is generated rather than chosen, and it is replaced on a schedule
without anyone doing anything. A connection that was set up by hand earlier is
adopted rather than duplicated, so there is nothing to tidy up first.

**A community is warned before its provider key stops working.** Brevo
deactivates an API key after 90 days without a send, which is a real prospect
for a quiet community and gives no warning of its own. The email screen now says
so at 60 days, while there is still time to do something about it.

**The email settings screen works for a community that has never used it.** A
newly created community got a spinner that never resolved, on the one screen
that could have configured email in the first place.

**The daily send counter counts everything, and counts it against the right
day.** Two faults: messages sent immediately rather than queued — password
resets, address verification, security alerts — were never counted at all; and
the sending day ended at midnight UTC regardless of the operator's own calendar,
which for a US operator is the early evening. Together they meant the screen
could report two messages when four had been sent. Both are fixed, and the day
boundary is now a deployment setting (`EMAIL_QUOTA_TIMEZONE`).

**Sending stops before the provider cuts it off, even across communities.** A
sending allowance belongs to the provider account, and communities without their
own key share one. Each counting only its own sends meant several communities
could exceed a shared allowance without any of them exceeding what it believed
was its budget. The screen now shows both figures — what this community sent,
and what the account has left — and the second is what decides whether a message
goes out.


---

## Signing in, per community

**Each community brings its own Google and Facebook sign-in.** A community
registers its own application with the provider and enters the credentials at
Administration → Sign-in Providers. Google appears on the sign-in page only for
a community that has set it up, Facebook likewise, and email and password are
always available — so a community that wants neither simply doesn't configure
them, and nothing looks broken.

There is deliberately no shared platform application to fall back on. Signing in
through somebody else's application would make that party — not the community —
the one a member granted access to, which is not a relationship to create by
default.

**Signing in with Google now works on every community, not just the main one.**
Google returns every sign-in to a single fixed web address, and a session issued
there did not reach any other community's address — which is why the previous
release said Google worked on the main community only. The return trip now
carries a signed record of which community the sign-in started on, hands the
session back to that community's own address, and the record is single-use and
expires in minutes.

**A community's credentials are stored encrypted and are never shown again.**
The settings page reports whether a provider is configured, not what its
credentials are. Leaving a field untouched leaves the stored value alone;
clearing it turns that provider off for the community.

**A sign-in cannot be carried from one community to another.** A Facebook
sign-in is now checked against the community's own application before it is
accepted, so a token issued for one community's application is refused by
another's.

### Fixes found while testing

**Cancelling a Google sign-in returns you to the community you started on.**
Pressing Cancel used to land you on the main community's address with an error,
which for anyone signing in to a different community looked like being thrown
out of the site entirely.

**Disconnecting Google now really disconnects it.** After disconnecting, signing
in with Google again silently reconnected it to the account with the same email
address, so the setting appeared not to work at all. Google now behaves the same
way Facebook already did: it refuses, and says the account isn't connected.

**A sign-in failure now explains itself.** When a provider rejected the
community's credentials, the site reported only that sign-in failed and recorded
nothing — the reason the provider gave is now written to the logs, so a mistyped
credential is a minute's work instead of a guess.

**The credentials form matches what it will accept.** It offered to save a
client ID without its secret, which the site then refused, and the explanatory
text under the field was covered by the Save button.

## A community's own look

**Every community now has its own artwork, and a community that has uploaded
none no longer borrows somebody else's.** The logo, login image and icon used to
fall back to a fixed set of pictures belonging to one community, so a brand new
community wore another group's identity until it uploaded its own. Those
fallbacks are now drawn from the community's own name and colours — its name in
the navigation bar, its initials as the browser tab icon — so it looks like
itself from the first minute.

**Error pages are yours.** The page shown when something goes wrong was a fixed
photograph that no community could change. It now uses your own colours, and
there is a new **Error Page Backdrop** slot in Site Settings if you would rather
supply an image. Leave it empty and you get the colour version.

**The page also tells people where they are.** When someone arrives without an
invitation it names your community, rather than pointing them at an unrelated
website.

**Achievements belong to the community that awards them.** Every community used
to share one list of achievements, with wording nobody but its original author
could change. Each community now has its own copy that its admins can rename and
edit, and renaming one leaves every other community untouched. Existing members
keep every achievement they had earned.

**Support links reach you.** The account deletion and data deletion pages listed
a fixed contact address that only one community could receive mail at. They now
show your community's own support address.

## Email that looks like your community

**Every message now carries your colours, not a fixed set.** Emails were built
in one community's palette regardless of what any other community had chosen, so
a group that had set its own colours still sent amber and brown. Message
headers, buttons and backgrounds now follow the colours set in Site Settings,
and the header matches the navigation bar members already see.

**Emails that had no design now have one.** Invitations, password resets, email
verification and security alerts were plain unstyled text with nothing on them
identifying who had sent them. They now carry the same header, logo and footer
as the rest, so a member can tell at a glance which community wrote to them.

**Your logo reaches email and notifications.** The picture at the top of an
email and the icon on a push notification were fixed images belonging to one
community. Both now use whatever that community has uploaded, and a community
that has uploaded nothing gets the platform's own mark rather than a stranger's.

## Calendar entries

**Calendar events are no longer stamped with an unrelated web address.** The
identifier attached to every calendar entry named a single community's domain.
It is now neutral. **One-time effect:** anyone already subscribed to a calendar
feed will see their existing entries replaced once when they next sync. Replies
sent from entries saved before the change are still accepted, so nobody's
response is lost.

## Choosing your community's colours

**There is now a colour screen: Admin → Appearance.** Three ways to use it,
each an escape hatch from the one before.

**Pick a palette.** Seven ready-made colour schemes — Amber, Indigo, Forest,
Ocean, Plum, Ember and Slate. Every one has been checked for readability, so
choosing one means never thinking about contrast. Most communities should stop
here.

**Or choose your own.** Set three colours — a primary for buttons and links, an
accent as your second colour, and the page background — and everything else is
worked out from them: hover shades, the navigation bar, the footer, text
colours, panel backgrounds and borders.

**Or fine-tune any single colour.** Behind an expander, every colour in the
system is listed with a plain description of where it appears — "Text on
primary", "Nav and footer", "Panel background" — and can be set by hand. **What
you set by hand stays set**, even if you change the three main colours later.
Each has an undo button to put it back to automatic.

**A preview beside it shows the result as you type**, and does not touch the
site you are looking at. Try a colour, decide against it, navigate away, and
nothing has changed. Only Save applies it.

### Text is now readable by default

**Text colours are measured, not assumed.** Previously the words on a coloured
button were always white — so a community choosing a light colour got white
text on a pale background that nobody could read, with no setting to fix it.
Every text colour is now measured against what it sits on and chosen for
legibility.

**This changes the default look.** White on the standard gold measured 2.7 to 1,
below the accessibility standard of 4.5, so gold buttons now carry dark text
instead of white. It is a deliberate correction, not a mistake.

**The screen warns you rather than stopping you.** If a combination is hard to
read, it says so and shows the measurement — and still lets you save, because
the decision is yours. Where there is a fix, there is a button that applies it
and then tells you exactly what it changed.

**A dark page background is not supported yet** and the screen says so plainly
rather than letting you choose one and discover the problem afterwards.

### Not sure what colours to use?

**The screen gives you a prompt to copy.** Paste it into ChatGPT or Claude,
describe your community in your own words, and paste the answer back. It is
checked before anything is applied, and previewed before anything is saved.

### Everything follows your colours now

**Cards, menus and dialogs used to ignore your choices.** They took their colour
from a fixed setting buried in the build, so a community with cool blue colours
still had warm cream cards and beige menus with nothing anywhere to change them.
They now follow your background.

**Panels inside pages, too.** Forty-four places across the app named a specific
cream or brown outright — the guest list on an event, announcement panels, the
calendar, leaderboard rows, the notification list. All of them now use your
community's colours.

**The special-event badge uses your own two colours** instead of a fixed blue
that belonged to no community.

Success, warning and error colours stay fixed. Red means error whatever your
community's colours are.

### Fixes found while testing

- **Publishing an event no longer changes its time.** An event set for 6:30pm
  could redisplay as 12:30 immediately after publishing. The saved time was
  always correct — reloading the page showed it properly — but the screen was
  briefly showing the wrong one.
- **The RSVP deadline no longer reads "12:NaN AM"** on an event whose time
  cannot be read. The line is hidden instead.
- **A failing restaurant search now says why.** Searching for a new restaurant
  could fail with nothing useful logged. The message from Google — an expired
  key, billing not enabled, the wrong permissions — is now recorded, which turns
  an unexplained failure into an instruction.
- **The invite form asks for a name before an email**, matching every other form
  in the app.
- **The Edit and Cancel buttons on an event no longer sit flush against the
  comment box** above them.

## A community on its own web address

**Signing in with Google now happens on your own address.** A community that
uses its own domain — rather than an address under the platform's — now
completes a Google sign-in entirely on its own site. Previously every sign-in
made a brief detour through the platform's address before returning, which
worked but meant members saw a host that wasn't their community's in the middle
of signing in. That detour is gone for communities on their own domain.

Communities on a platform address are unchanged, and they should be: that
detour is what lets a new community offer Google sign-in with no setup at all.

**Which address to register is shown to you.** The setup screen tells you the
exact callback address to give Google for *your* community, with a copy button.
It is no longer the same for everyone, and there is no way to tell by looking —
so it is shown rather than described.

**A community on its own domain sends its own email.** If your community has
its own web address, it now uses its own email account rather than the
platform's. Mail from an address that doesn't match your community was
confusing at best, and your own provider account is the one that has verified
your sending domain in any case. Communities on a platform address continue to
send on the platform's account, exactly as before.

If your community is on its own domain and hasn't set up an email provider yet,
the email settings screen now says so plainly — because until it's set up, no
invitations, address verifications or password resets can be sent at all.

### Fixes found while testing

- **Connecting a Google account works again.** The "Connect" button in Account
  Settings could not succeed: it started an ordinary sign-in, which refuses when
  you already have an account. So connecting Google required already having
  Google connected. It now links properly to the account you are signed in to.
- **The footer names the right company.** It was built by adding a fixed suffix
  to a community's name, which produced a company that does not exist for every
  community but one — and disagreed with that community's own Terms page. Both
  now name the same operator.
- **Email templates come from the right account.** A community using its own
  email provider could have some messages silently fail to send, because they
  referred to a template in the platform's account rather than its own. Those
  messages now send.
- **A mistyped sign-in credential is caught when you save it.** Password
  managers sometimes fill the wrong value into these fields — an email address
  where a client ID belongs. That used to be accepted, and only surfaced later
  as a sign-in failure on the provider's own error page, with nothing pointing
  back at the field. It is now refused as you save, with a message saying what
  the value should look like. Extra spaces pasted along with a credential are
  trimmed rather than stored.

## A front door for the project itself

**The project now has a public landing page.** Visiting the main
CommunityEvents address — rather than any particular community's — now explains
what the project is and what a community gets from it: events with a seat limit
and a cutoff, a shared list of venues, an invite-only roster, points and
achievements, a subscribable calendar feed, and reminders by email and push.
Previously that address showed the same members' home page every community
shows, which assumed you already belonged to one.

It is shown only to visitors who are not signed in. If you have an account on
that address, signing in takes you to your usual home page exactly as before.
Every other community is untouched — their own addresses still open straight to
their members' home page, signed in or not.

The page carries a link through to the demo community, so someone can look
around a working community before asking to join one.

**It wears the operator's own name and colours**, read from that community's
settings rather than written into the software, so an operator who renames their
deployment or changes its palette sees the front page follow along.

## Search engines

**Test and staging deployments are no longer offered to search engines.** A
stage instance is a public web address serving trial data, and until now nothing
told crawlers to leave it alone — so it could be indexed and shown in search
results alongside the real site. Staging deployments now decline crawling;
production deployments are unaffected and remain indexable.

Per-community control over search listings — whether a given community appears
in search results at all, and the description and preview text shown when
someone shares its address — is a separate piece of work still to come.

## Try a community of your own

**Anyone can now ask for a demo community and get their own private one.** From
the project's front page, give your name, an email address and a password; a
confirmation link arrives by email, and following it builds a complete working
community with you as its administrator.

It is genuinely your own. Nobody else can see it, and you see nobody else's — so
you can rename things, delete things, invite people, change the colours and
generally find out what breaks without any of it touching another visitor.
Earlier plans for a single shared demo were dropped for exactly this reason: an
administrator can see every member's email address, so a shared demo would have
shown each visitor the previous visitors' real addresses.

**It arrives with a community already in it**, rather than as an empty shell.
"Riverside Community Events" comes with its own logo and colours, a written Our
Story, five venues with photographs, scheduled and past events, members, RSVPs,
attendance history and ratings — so the pages look like a community in use,
which is the thing worth evaluating.

**Its address is generated and unguessable**, something like
`demo-a1b2c3d4.…`, and that is deliberate: a demo is temporary, and an address
you chose would start to feel like property. The "your demo is ready" email is
the durable copy of it, so keep that message — losing the tab otherwise loses
the demo.

**It is deleted after seven days**, and sooner if nobody signs in for a couple
of days, along with everything in it. Don't keep anything there you would mind
losing. If you finish early, an administrator of a demo can delete it
immediately from the admin screens, which also frees the slot for somebody else.

**A demo cannot send email.** It will not mail your members, your invitees or
anybody else, whatever you do in it — the one exception being the two messages
the project itself sends you: the confirmation link and the address it created.

A few demos run at a time, so the door occasionally says to come back later.
Confirming the email is what reserves one, so an unopened link does not hold a
slot for long.

## Operator screens

**The Communities list tells demos and real communities apart.** Demos are
labelled with the date they disappear, and the list can be filtered to one kind
or the other and sorted by what expires soonest or what was used most recently.
Every community now shows when somebody last signed in, which is the quickest
way to spot one going quiet.

**Demo communities can be deleted outright without being suspended first.** A
real community still has to be suspended and have its address retyped before it
can be deleted — that protects somebody's members. A demo deletes itself within
the week regardless, so the extra step bought nothing.

**There is now a list of people who asked for a demo and never set it up.** A
request creates nothing until its link is followed, so these were previously
invisible while still holding a place in the queue. Each shows when it was
asked, how long the link has left or that it has expired, and the address it
came from; any of them can be withdrawn to free the place immediately rather
than waiting for the daily cleanup. The list also says how much of the demo
capacity is in use and what it is in use for.

## Email

**Messages sent immediately are now recorded in the email log.** Password
resets, address verification, the account-locked security alert and two event
notifications are sent straight away rather than queued, and until now the log
only recorded them when they *failed* — so a message that arrived perfectly was
invisible on the screen meant to show what a community had sent. They are now
written to the log as sent, and the sending dispatcher does not pick them up a
second time.

## Behind the scenes

**The application now reads visitors' real network addresses.** Behind the
reverse proxy every request appeared to come from the proxy itself, which made
the per-visitor rate limits act as one shared limit for the whole deployment
rather than per person. Rate limiting is now per visitor as intended.

## Accounts and sign-in

**Connecting a Google or Facebook account now tells you both addresses when it
refuses.** A provider account may only be connected to the account with the same
email address, and the refusal used to say so without naming either — leaving
you to guess which of your addresses the provider actually used. It now names
the provider's address and this account's, so the mismatch is visible rather
than inferred. Facebook's refusal also opens as a dialog now, the same as
Google's, instead of a message that fades at the bottom of the page.

## When someone replies to an invitation

**You can now see every reply that comes back.** When a member taps Accept,
Maybe or Decline on a calendar invitation, their answer travels back to us as an
email — and until now, if anything about that reply could not be read, it simply
vanished. The member saw their answer go; nothing changed on the site; and there
was nothing anywhere to explain why. Admin → Inbound mail is the record of what
arrived and what became of it.

**Every outcome says what it was, in words.** A recorded RSVP, a reply that
changed nothing because the member had already answered the same way, an address
belonging to nobody in your community, an invitation that no longer exists — each
reads as itself instead of as silence.

**"Propose a new time" is no longer lost.** Some calendar apps let a guest
suggest a different time instead of answering. That is a real request from a real
member, and it now appears with the time they asked for, so somebody can answer
them. Nothing is changed automatically: a different time is a different event,
and that is the organiser's decision.

**Replies that match no community reach the person who runs the deployment.** A
message that cannot be matched to any community is the one most likely to mean
something is misconfigured, so it is visible to the operator — who can see every
community's inbound mail — while each community sees only its own.

**A reply we cannot deliver is handed to a person instead of being dropped.** If
the site is unreachable at the moment a reply arrives, the message is forwarded
to the operator rather than discarded, so the RSVP can still be honoured by hand.
Nobody gets a bounce for an outage that is ours.

## Updates and release notes

**The thanks line now credits members from other communities too, without
naming them.** Release notes are shared across every community on the
deployment, but the people who asked for a change are not — so a note shipped on
another community's suggestion previously thanked nobody at all. Those
contributors are now counted and thanked as "a community member", while their
own community still sees them by name. Members who marked their report private
are unchanged: they were already thanked anonymously.

**A release you have already read stays read.** Taking a release note back off
the site used to re-announce the previous one to everybody, so every member saw
a "what's new" splash for an update they had already dismissed weeks earlier.
Announcements behaved the same way when the newest was deleted. Both now
remember how far you have read rather than which note was last shown.

**The release-note editor is now reachable only by the deployment operator.**
Release notes apply to every community, so they were never a community's screen
to edit — but any community's admin was still offered the link and could open
the page, which then refused every action on it. The link is no longer shown
and the page no longer opens.

## Bugs and feature requests now reach the people who build the site

**Bugs and feature requests now go to the developers; comments stay with your
community.** A community's own Feedback board reaches that community's admins
and stops there, which left no way at all to tell the people running the
platform that something was broken or missing. Those two now have their own
screen — **Bugs & requests**, next to your community's Feedback — and any member
can use it, because the person who runs into a problem is usually the one it
happened to.

**Your community's Feedback board is now for comments about your community** —
its venues, its schedule, how things are going. That is the part nobody outside
your community ever sees, and it has not changed. The feedback form now points
you at the right place rather than offering a Type menu whose options went to
different audiences.

**Reports written before this change stay exactly where they are.** They were
written for your community's admins, so they remain yours and remain private to
you; only new ones take the new route.

**It is a shared board, and it says so.** Every community's administrators see
the same list, so you can tell something is already reported instead of raising
it again — and the form says plainly that other administrators will read it, so
nothing personal should go in it. Your own community's Feedback board is still
the private one, and nothing on it is shared. Reading the list is an
administrator's view; reporting is open to everyone.

**Who reported what stays with the community it came from.** Your own
community sees the reporter's name; other communities see only "a member of
another community", with no name, no role and no community named either. Only the
developers see both, because answering a report means knowing who to answer.
Only the developers can change a report's status, so nobody can edit anybody
else's.

**Demo communities are left out of this entirely**, in both directions — a demo
is open to anyone who asks for one, and the board carries real communities'
operational detail.

## Telling us how a demo went

**Demo communities now have their own short survey**, linked from the standing
demo notice. A demo is deleted automatically within a week, but what gets
written here is kept and read by the people building the platform, so a trial
that ends still leaves something behind.

It asks how it went overall, whether you would run your own community on this,
what worked, what got in your way, and anything else. **Every question is
optional** — answer one or all of them.

**Your email address is kept with it**, so the team can follow up — the form
says so before you write anything. It is the only detail that outlives the
demo, and without it there would be no way to reply once the community is gone.

## Screenshots on feedback and reports

**You can attach screenshots to a feedback ticket or a platform report** — paste
one anywhere on the page, or add a file, up to five. They are attachments on the
ticket rather than pictures inside the description, so a long screenshot no
longer counts against how much you are allowed to write, and a report that is
mostly pictures is no longer rejected for being too short.

Attachments appear as thumbnails that open full size, and a note on the form is
worth repeating: **a screenshot shows everything on it**, so crop out member
names and addresses before attaching one — the platform board is read by the
administrators of every community.

## Credit where it is due, on the right release

**The people who report things now get credited accurately.** When a bug or
request you filed ships, the release note in your own community thanks you by
name — and the same note, read in another community, says only that a community
member asked for it. One note, written once, reading correctly everywhere.

**Two people are two people; one person is one person.** A release that fixed
two things reported by the same member used to thank "2 community members" when
read elsewhere, which made one contributor look like a crowd. It now counts
people.

**Release notes are listed in the order they were published**, with anything
still being drafted at the top, so the dates on the screen read the way you
expect.

## Fixes carried over from DinnerBears

**Upcoming events follow their venue.** Rename one of our locations, or correct
its address, and upcoming events there show the change straight away. Past
events keep the name and address they had on the day.

**Creating an event as Published sends the invites.** Before, an event created
straight as Published skipped the automatic invitations that an event published
later would have sent.

**Accepting a calendar invite from Gmail now records your RSVP.** Gmail sends
its replies in an encoding the site misread, so pressing Accept, Maybe or
Decline appeared to do nothing. Replies land against the right community even
where a community uses its own domain.

**"I Made the Reservation" works for the member who was asked.** The button was
only ever usable by organizers, which is the opposite of who it was for.
Reservation times also display correctly now — a 6:30pm dinner no longer reads
as 12:30.

**Release notes read in your community's own words.** Where a note mentions
points, events or locations, it now uses whatever your community calls them,
everywhere the note appears rather than on one page only. Notes are also
listed in the order they were published.

## Your Facebook group and your site stay in step

If your community organises on Facebook as well as here, the two no longer have
to be kept in line by hand. Events created here are mirrored to your Facebook
group, and people who say they are Going on Facebook are counted here — with
their +1s, whether or not they have an account on the site.

**One headcount, from both places.** An event's total counts members who said
yes here, the guests they are bringing, and everyone Going on Facebook. A guest
who cancels stops being counted. The number you see on the event page is the
same number written into the Facebook event description, so a table is booked
from one figure rather than two that disagree.

**Facebook people are matched to members by a human, never automatically.** Two
people can share a name, and a wrong match would mark the wrong member as going
and email them about an event they never chose. A new screen lists everyone
seen on your Facebook Going lists, suggests exact name matches for you to
confirm, and lets you mark someone as having no account here — they are still
counted, just no longer waiting on a decision.

**Matching someone takes effect straight away.** The moment you link a Facebook
person to a member, the events they are Going to become their RSVPs, and any
past event they were marked as having attended is credited to them properly —
points, awards and achievements included, exactly as if they had been a member
on the night.

**Members who have left are never quietly re-added.** Someone banned or removed
stays linked so you can see who they were, but is never added to an event and
never counted.

## Events at a private home stay private

A Facebook event is public far beyond your membership. When one of your events
is at a location marked private — usually somebody's home — its address, its
map and its photographs are **not** published to Facebook. A photograph of a
house gives the address away just as surely as the address does.

If your private locations are places you are happy to publish, an admin can
turn this off for the community on the Automation Accounts screen. It is off by
default, and the setting belongs to each community separately.

## Connecting an outside service

**Automation Accounts** is a new admin screen for the accounts that outside
services act as. It creates the account, issues its access key — shown once,
and stored only as a fingerprint, so a lost key is replaced rather than
recovered — and shows the web address to point the service at, which is
specific to your community.

**Each account says which community it belongs to.** These accounts are not
people: they cannot sign in, never receive email, and do not appear in the
member directory. Their addresses now name your own community rather than the
platform, so two communities' accounts can be told apart at a glance.

**Turning an integration off takes one change.** Each account has a setting for
which service it acts as. Switch it away and its key stops working immediately;
switch it back and the same key works again, with nothing to reissue.

## Meeting in more than one city

Some communities meet in several places. **Cities** is a setting you turn on
when yours does, and leave off when it doesn't — and when it is off, cities are
invisible everywhere rather than being an empty field on every form.

**With it on, every event and venue is filed under a city**, and members choose
which cities they want to hear about. That choice is no longer one city or all
of them: a member can pick any combination, so somebody who is happy to travel
to two of your three cities can say exactly that. The choice applies
consistently — to the events they see, to their calendar feed, and to which
events they are invited to.

**A city never gates anything.** A member can RSVP to, rate and attend an event
in any city, whatever they have chosen to be notified about. The setting
decides what reaches them, not what they are allowed to do.

### Retiring a city

**A city is never deleted — it is retired.** Retiring one stops it being offered
on any form, and nothing else: its row stays and every event, venue and member
pointing at it stays valid. Before it goes, you are shown exactly what will move
and where, counted per kind of record.

**Past events keep the city they happened in.** A dinner that happened in
Indiana happened in Indiana, and a community that stops meeting somewhere should
not retroactively have met somewhere else. Upcoming events, venues and members
move to a city you pick; history stays put.

### A default city

**One city is marked the default**, and it is the one everything with no city of
its own is filed under — new members when they join, and new venues and events,
which now open with it already selected instead of an empty box. Your first city
becomes the default automatically, so a community meeting in one place never has
to think about the setting at all.

### Turning the setting off and on again

**Turning cities off writes nothing but the setting.** Your cities stay, and so
does every assignment, so turning it back on lands where you left off. Earlier
in testing it cleared assignments and retired every city, which made the round
trip quietly destructive — turning it off and on again moved every member, venue
and upcoming event into whichever city happened to be restored first.

**Turning it on files anything with no city under the default**, so you are never
left with records the forms cannot save.

### Also in this release

- **City subdomains are gone.** Addresses like `cincinnati.example.com` were
  never used, and a city is a property of an event rather than a separate
  website. Everything they offered is still available from the filters and from
  Profile → Settings.
- **The city filter reads "All cities"** rather than appearing blank.
- **Each community's cities are its own.** They are no longer shared across
  every community on the deployment, where one community's admin could rename or
  retire a city another depended on.
- **Facebook groups have been removed.** Facebook blocks automated posting to
  groups, so the feature had stopped working; invites that record Facebook as
  their source are unaffected.

## Fixes found while testing

- **A calendar invitation is no longer ignored.** Every invitation carries a
  version number that has to climb; ours reset to zero every eleven and a half
  days, and after each reset calendar apps silently discarded the update. A
  member who changed their RSVP could be left with the old answer in their
  calendar while the site showed the new one, with nothing to indicate anything
  had gone wrong. This affected invitations, subscribed calendar feeds and the
  Add to Calendar download.

  *If your calendar is currently showing the wrong answer for an event, change
  your RSVP away and back — the correction is sent with the next invitation, not
  applied retroactively.*

- **An invitation that expires in 48 hours now expires in 48 actual hours**,
  rather than at a fixed time of day that could cut the window short.
- **Moderators can work the Facebook review queue**, which previously required
  an admin. A queue that failed to load now says so instead of appearing empty.
- **A venue or event can be created while cities are off**, which the form
  previously refused.
- **A note added to the hero image no longer pushes the images out of line.**

## Bringing an existing community across

A community that already runs on DinnerBears can be moved here whole, in one
pass, rather than rebuilt by hand. Everything the community is made of comes
with it: its members and their profiles, every venue and event with the
photographs attached to them, ratings, comments, announcements, invitations,
achievements and points, and the history behind all of it.

**Nobody has to do anything on the day.** Members keep the password they had,
so signing in works exactly as before. Anyone who subscribed to the calendar
feed keeps receiving events at the same address — the subscription is carried
across rather than reissued, which matters because a calendar that quietly
stops updating gives no sign that anything is wrong. Who invited whom is kept
too, so the community's own lineage survives the move.

**It can be rehearsed.** A dry run reads the old site and writes nothing at
all, reporting exactly what would be brought over, what would be left behind
and why. The real run refuses to start unless it is told the name of the
database it is about to write to, and refuses to run twice into the same
community.

**A community arrives unable to send email, on purpose.** Its stored keys are
not carried across unless they are explicitly asked for, and both email
providers arrive switched off. An imported community cannot mail its members
until somebody turns it on, which is what you want while you are still checking
that everything landed correctly.

**Three things are deliberately left for you to do** after the move: copy the
uploaded files across, upload the community's logo and other images, and enter
its Google and email credentials. Each is reported at the end of the run rather
than assumed.

### Fixes found while testing

- **The name of whoever reserved a table is no longer lost.** It was being read
  as if it identified a member account, and because it never could, the name was
  blanked on every event that had one — fourteen of thirty-two in the first real
  rehearsal, each reported as routine.
- **"Credentials withheld" now actually means the community cannot send.** The
  keys were being left out while the switch that uses them stayed on, and a
  community sitting on a subdomain of this deployment would fall back to the
  deployment's own email account — able to mail every member it had just
  imported, while the report said its credentials had been withheld.
- **Deleting a community now reports everything it removed.** Tables emptied as
  a side effect of another table being emptied were counted as holding nothing,
  so the permanent record of a deleted community understated it — by 299 rows
  across four tables in the case that found it. Nothing was ever left behind;
  the record was simply short.
- **The home page photograph spans the full width of the page**, instead of
  stopping just short of the bands above and below it.

## Your profile pictures and your store are your own

The set of profile pictures members choose from now belongs to your community,
and so does your merchandise store. Before, both were shared across every
community on the site: one set of preset pictures, one store link.

**Your picture set is yours to curate.** Adding a preset adds it for your
members, and removing one removes it for your members — neither reaches
anybody else's community. Previously an administrator editing the list was
editing it for everyone, without any way to tell.

**Two communities can now offer the same picture.** A preset is identified by
the file behind it, and a file could only be claimed once across the whole
site, so whoever added it first put it out of everyone else's reach. Each
community now keeps its own list and the same picture can appear in as many as
want it.

**Your store link is yours.** The shop address and the founding-member product
link are set per community now. A community that has not set one up sees
nothing, rather than being pointed at somebody else's shop.

**Removing a preset still never disturbs anybody's picture.** A member keeps
the picture they chose until they choose another — exactly as before.

**A new community starts with a single neutral placeholder** in its picture
set, rather than inheriting a list it did not choose. Upload your own set in
Admin → Appearance whenever you like.

### Also in this release

- **The list of preset pictures now requires you to be signed in.** It is a
  list of what your community offers, and there is no reason for a passer-by to
  be able to read it.
- **A community brought across from the old site now carries its preset
  pictures and its store link with it**, along with everything else. Both were
  previously left behind and had to be set up again by hand.

## Checking your email setup without mailing anybody

**You can now prove your community's email works before a single member
hears from it.** Admin → Email has a *Setup check*: press the button and you
receive one real calendar invitation at your own address. Reply to it from your
mail client — Accept, Maybe or Decline — and the page moves to **Passed**.

That reply is the whole point. It is the only thing that proves every part of
the chain at once: that your sending key works, that your sending address is
accepted, that your messages leave correctly, and — the part nothing could
check before — that replies from your members find their way back to us. Until
now the only way to discover a broken setup was for a real member to send a
real reply that quietly went nowhere.

**The invitation goes to you and to nobody else.** There is no field to type
somebody else's address into, by design: this is a diagnostic, not a way to
send mail. No member receives anything, and no RSVP is recorded against any of
your events.

**You can Accept and then Decline**, which takes the test entry off your
calendar. Both replies count and the check stays passed.

**Failures say what is wrong instead of going quiet.** If no sending
credentials are set, if your own address has been suppressed after a bounce, or
if your provider refuses your key, the check says so in those words and names
the cause. It never sits there looking as though a message is on its way when
nothing was sent.

**The check resets itself whenever you change your sending key**, because a
check that passed against a key you have replaced tells you nothing about the
key you are using now.

**Replies to the check appear in Inbound Mail as their own kind of entry**, so
a setup check is never confused with a member's RSVP.

### Also in this release

- **Calendar replies with long identifiers are now read correctly.** Mail
  clients split long lines when they reply, and a reply split in the wrong
  place used to be filed as unreadable. Found while testing the setup check
  above — it was reaching us all along and simply not being understood.

## Artwork that fits where it is shown

The **Site Settings** screen gives you a prompt to hand an AI image generator,
so a community without a designer can still get a matching set of artwork. The
prompt asks for six images and tells the generator what each one is for.

**Four of those six asked for the wrong shape.** The sizes in the prompt had
never been checked against the space each image is actually drawn in, so an
admin could follow the instructions exactly and still get a logo that reads
small, a splash panel sliced down the middle, or a backdrop with its subject
cropped off. Every slot has now been measured on a desktop and on a phone, and
the prompt asks for what the page really shows.

**Where an image is cropped, the prompt now says so.** The welcome banner and
the panel beside the sign-in form change shape with the window — wide on a
desktop, tall on a phone — so no single size can ever fill both. Rather than
name a size that is only right once, those two now explain the crop and ask for
the subject to be centred, which is the thing that survives it.

**The "Our Story" picture is never cropped, and now says that too.** It is
shown whole at whatever shape you give it, so a portrait or a square is just as
welcome as a landscape. That was always true and nothing in the prompt
mentioned it.

### Also in this release

- **The error page backdrop fits its frame.** Error pages sit in the same
  centred column as every other page, but the backdrop was specified as though
  it filled the window, so roughly a third of each upload was cut away. The
  frame is now a fixed shape and the prompt asks for exactly that shape, so a
  correctly generated backdrop is shown whole on any screen.
- **The logo instructions describe the real size.** The prompt claimed the
  community name had to be legible at 160 pixels wide; it is drawn at about 96.
  Asking for the right size produces a mark that reads in the navigation bar
  rather than one tuned for space that was never there.

## A graphic at the bottom of your emails

**Site Settings → Images** has a new slot, **Email Footer**. Upload a wide
banner and it is drawn across the bottom of every email your community sends —
invitations, RSVP confirmations, reminders, password resets, the lot — just
above the line carrying your name and tagline.

Leave it empty and nothing changes: your emails keep exactly the footer they
have now. There is no stock image behind it, on purpose. A default would mean
every community that had not replaced it mailed out somebody else's artwork.

**A wide banner works best, around 1200 pixels across.** It is sent at 600
pixels wide and scales down on a phone. Mail clients will not load it until the
reader allows images, so keep anything that has to be read out of the graphic —
the text above it is what always arrives.

## Where your community runs

The footer now carries a line crediting the platform: **your community's name,
powered by www.communityeventsproject.com**, with a link. It sits just above the
version number, in your own branding.

Communities hosted on communityeventsproject.com itself do not see it — there is
nothing to tell them.

## Held for 2.0.1's Staff Notes

**Not released. This is operator copy with nowhere to put it yet.**

The work below shipped in **2.0.1**, but every word of it is about screens
only an admin sees, and a release note today has one body that every member
reads. Rather than put Email Admin's provider toggles in front of people who
cannot open Email Admin, 2.0.1's note carries the member-facing half and this
half waits (Rob, 2026-12-06: "cut out of the release notes the admin/member
only stuff and we can release the Notes (not the code) with the next
version"). Nobody is missing anything in the meantime -- this deployment has
no other admins today.

**When v2-86 lands, this becomes `api/release-notes/2.0.1.admin.md`** and is
dropped in against the release it actually describes. The importer upserts by
version with `ON DUPLICATE KEY UPDATE`, so a redeploy fills 2.0.1's Staff
Notes box without republishing it or moving its date -- which is why this is
held for 2.0.1 and not folded into whatever ships next.

### Email that goes out when you say it should

**Switching your email provider on and off now decides every message, not
most of them.** Password resets, address verifications and invitations took a
different path from the rest of your mail, and that path ignored the
switches -- so a community that had turned a provider off could still have mail
go out through it, and a community relying on the overflow provider found
those messages never sent at all. Both now follow the same rules as everything
else.

**Mail that could not be sent is held, not lost.** When no provider is
available a message is marked **blocked** and waits. Turn a provider back on,
press **Retry**, and it goes. Blocked mail used to be skipped by Retry, so it
sat there permanently with nothing on the screen suggesting otherwise.

**Retry tells you what it actually did** -- how many held messages it released
and how many previously failed ones it tried again -- rather than one combined
number covering two different situations.

**Email Admin warns you when a provider is configured but switched off.**
Saving an API key deliberately does not switch the provider on, which is
sensible but used to be silent: the natural sequence of pasting a key, running
the setup check and sending an invitation ended with the invitation blocked
and nothing explaining why. The warning now sits beside the toggle, and when
*both* providers are off it says plainly that nothing will send at all.

**Both credential panels now tell you the same things**, including the date
each key was last set.

### Invitations

**You can re-send anyone's invitation** from the admin invite list. It is the
same invitation -- the link does not change and the expiry does not move.
Members can re-send their own; admins can re-send anybody's.

**Accepted invitations no longer offer a Revoke button.** Revoking one did
nothing useful -- the member had already joined -- but it relabelled the entry
"Revoked", which read as though their access had been withdrawn. Removing a
member is a separate action. A multi-use invitation link that has only been
partly used can still be revoked, which stops the remaining uses.

### On a phone

- **The invitations list** no longer scrolls sideways. Each invitation is a
  card with its details on their own lines, so nothing is hidden off the edge
  of the screen.
- **Email Admin's credential sections** no longer overlap each other, and a
  hint no longer prints on top of the field below it.

## Calendars, cancellations and venue names

### Your calendar keeps up with the event

**Moving an event now moves it in everyone's calendar.** Before, a dinner that
changed date or time changed on the site only -- the entry already sitting in
members' calendars stayed where it was, and pressing resync did not help.
The invitation that created the entry is now updated in place, so the event
moves where you actually look for it.

**Cancelling an event now withdraws it from members' calendars** instead of
leaving a dinner on the calendar for a night that is not happening.

### Cancelling asks before it acts

**Cancelling an event now asks you to confirm.** The buttons say "Keep the
event" and "Cancel the event", so there is no ambiguous "Cancel" to guess at,
and backing out leaves the event exactly as it was.

Previously the only prompt was for the cancellation reason, and dismissing it
cancelled the event anyway -- there was no way to change your mind once the
prompt appeared. The reason is now an optional field in the same box: leave it
empty and the event is still cancelled, with no reason given.

### Renaming a venue updates the events scheduled there

**When you rename a venue, events already scheduled there follow it.** An
event titled "Dinner at <old name>" becomes "Dinner at <new name>". This
matters most for a home first entered under its street address: correcting the
venue's name now takes the address off the events as well, instead of leaving
it in the title of every dinner already booked.

Titles written by hand are left as they were, and so are events that have
already happened -- a past dinner still records where it actually was.

## Records of when things changed

**Every change now records when it happened.** Dates stopped advancing at the
cutover, so a record edited last week still showed the date it was imported.
Anything edited now carries the time of the edit.

**Tables that recorded only one half of the story now record both** -- when a
row was created and when it last changed. Existing rows were filled in from
whichever date was already known, so nothing shows a blank.

## Times, and the zone they are in

**Your community now has a time zone, and every time says which one it is.**
Event times used to be stored with no zone recorded anywhere, which worked
only because every community happened to be in the same one. Times now carry
their zone -- on event cards, on the event page, on the RSVP deadline and in
calendar invitations -- so "6:30 PM EST" reads the same to a member at home
and a member travelling.

**Times are shown in the community's zone, not the viewer's.** These dinners
happen in restaurants, so the restaurant's local time is the real one. A
member checking from another state sees when to be there, not what their own
phone makes of it.

**A community that spans more than one zone can set a zone per city.** A
community based in Ohio with a city in Kansas lists the Kansas dinners in
Central time, on the same page, each labelled. Cities without their own zone
follow the community's, and the cities screen says which is which.

**Changing a zone asks what should happen to the events already scheduled.**
Picking a new zone shows how many events it affects and one of them written
both ways, then offers the choice: keep the times as they were typed -- a
6:30 PM dinner stays a 6:30 PM dinner -- or keep the exact moments and let
the displayed times move. Events that have already started are never changed.

**Choosing a zone is a search, not a scroll.** Typing part of a city name
finds it, so "New York" reaches `America/New_York` without hunting through
four hundred entries.

## Events leave Upcoming two hours after they start

**An event stays in Upcoming for two hours past its start time**, then moves
to Past. Before this it lingered until midnight. The two hours are there on
purpose: somebody running late should still be able to find the dinner they
are late for.

## Calendar entries are stamped at the right time

**Calendar invitations and the subscription feed now carry the correct
time.** They were previously stamped five hours early, so an entry added from
an invitation sat at the wrong hour in the member's calendar. Entries already
in a calendar correct themselves the next time the feed is read.

## Photographs and logos belong to the community that uploaded them

Every file uploaded to the site -- restaurant photographs, logos, profile
pictures, custom icons, screenshots -- used to be kept in one shared place,
with nothing recording which community it came from. Each file now sits in its
community's own storage.

**A file from one community can no longer be opened from another's web
address.** Before, anyone who knew a photograph's address could open it from
any community on the site, because the address was the same everywhere. A
photograph is now looked for only among the files belonging to the community
whose address was asked for, so a link from somewhere else simply isn't found.

**Screenshots attached to feedback now require signing in.** The feedback
board was already members-only, but the screenshots attached to its items were
not -- anybody with the address could open one. These are pictures of members'
own screens, often showing their own account, so they are now behind the same
sign-in as the board they belong to.

**Logos and restaurant photographs stay public, on purpose.** A logo has to be
readable before anyone has signed in -- it appears on the sign-in page, on
invitations, and in emails, where the recipient's mail program fetches it with
no session at all. Those remain open to anyone with the link, as they were.

**Deleting a community now removes its uploaded files too.** Previously its
records were deleted and its photographs stayed on the server indefinitely,
with nothing left to say whose they had been. Deletion now clears both
together.

**Links already saved or sent keep working.** Addresses recorded in older
emails, announcements and bookmarks resolve exactly as before -- nothing
anybody has already received has stopped pointing at the right picture.
