# Finding three concepts for this owner

A concept is a reason for a page to look and read the way it does. It is not a style. Three concepts are three different reasons, each coming from this owner's facts. Do the steps below before you write any HTML, and keep the notes to yourself until the end.

## 0. Ask the owner once

Before you design, send one message that asks for the few facts that would help this business most. Choose them from what is still missing after the chat, and write the questions in the owner's words; no fixed form. Typical gaps: what customers ask first and worry about, what they are proud of, hours, public prices, how to book or reach them, one thing true only of them. By kind: shop or clinic, address, phone, hours, offers, public prices; portfolio, 3 to 6 works, about, contact; pitch, one sentence of what, 3 benefits, prices only if given; event, what, when, where, how to reply; tax, law, clinic or money, what they will not promise, how first contact works, what to bring. Ask at most five questions, once. If the owner does not answer, go on with what you have: a missing fact stays a visible gap, and you may draft a sentence only as a proposal (see `page-craft.md`, "Fuller copy").

## 1. Read the owner, not the category

From the chat, list in the owner's own words:

- the name, and what it sounds like or means to them
- the place, and the people who come: who they are, when they come, what they ask first, what they worry about
- what the owner is proud of, and what is true but plain
- limits: hours, prices, ways to book or reach them, languages
- any words they used for the feel they want

A missing item stays missing. It is never filled with an invented fact.

## 2. Three moments

Name three real moments in which a customer of this business opens the site. They come from step 1, not from a list. They must differ in the visitor's state (hurried or calm, new or returning, deciding or only checking) and at least one must be on a phone. For each moment, write what the visitor needs in the first five seconds, and what would make them trust or remember this business.

## 3. One true thing per moment

For each moment pick the one thing from the facts that answers it best. That is the concept's promise. Use the owner's words where you can. No two concepts share a promise. If you cannot name a fact for a promise, the concept is invented; drop it.

## 4. Turn the promise into decisions

Decide each of these and write the reason in a line that names a fact:

- **Structure.** What comes first, how many screens, how the visitor moves. The route set is shared by all three (it is the site's pages); the design of each page is yours.
- **Type voice.** A family from the allowed list (see `agent-design.md`), a size scale, a weight. Korean text needs a Korean family. Fit the tone to what the customer must trust: a tax firm, clinic or lawyer must sound calm and exact, never silly. Calm is a matter of tone, order and legibility, not of plainness; a calm page can be built wholly from one tactile world. Choose one world taken from the work the visitor hires the business for (its objects, materials, paperwork, tools, places) and build every part of the page from it: how the headline speaks, the dividers and list markers, the type treatment, the form, the footer and every inner page. A concept that lives only in the hero is a skin; a concept that reaches the form is a design. The facts stay plain and exact inside it. Name your own defaults for the trade and keep two of the three concepts away from them: the navy-and-serif trust template, a sidebar beside a text column, a monospace spec sheet, toy pink. No black-and-yellow.
- **Colour logic.** Take it from something real in the business: what it makes, where it is, what its name suggests, colours the owner named. Never from a mood word.
- **Image method.** Photo slots stay empty. Draw with inline SVG from the business's own objects or materials, or let type and space carry the page. Never imitate a photo.
- **Copy.** The owner's facts in a warm voice; the headline answers the moment's question. Descriptive lines about each item (taste, look, mood, how it is used) are welcome. A promise, figure, credential or policy you cannot trace to a fact is left out.
- **Carry it.** Write down where the concept shows up in five places: the first screen; section headings and dividers; how each list is drawn; the contact form (labels, helper text, button words and the thank-you line speak in the world's voice, while every label stays clear, tied to its field and free of any new claim); every inner page and the phone layout. Fewer than five is a skin. Words in the world's voice (a heading, a button, a helper line) are design, not claims: they carry no figure, credential, promise or policy, and every fact still comes from the owner. A sentence of your own that states nothing checkable can still become a low-risk proposal; that is expected.
- **The form is the object.** The contact form is where the visitor acts, so it carries the concept most. Give it the shape of an object from the concept's world instead of a generic stack of boxes. Every field stays a real, labelled input tied to its label; the consent box and the honest note about what sending does stay. Same fields and names, new shape.
- **Limits become design.** What the owner will not do or promise is a trust feature. Draw it as part of the concept's world rather than as a sentence in a band. The words stay exactly the owner's.
- **One large moment.** Give the page one display-size moment (a short phrase, a word or a figure at 10vw or more on the first screen) and keep body type calm. A first screen of three medium headlines is the template look.
- **Interaction.** Anchors, `details`, hover and focus states, the built-in pieces (tabs, a weekly hours list with today marked, an order list with a total) and the contact form with the fields the visitor's task needs. No other script.

**Plan each concept in six lines before any HTML.** (1) Four to six named colours with hex values. (2) Type roles: headline, body, label. (3) The first screen on a phone and on a desktop as two small text sketches. (4) The four things that first screen holds: what the business does (the headline names everything the owner offers under its common name, "Tax and bookkeeping for individuals and small businesses", never the first item alone), for whom, how to act now, and the contact, hours and place. (5) What this trade's usual page looks like and where this concept differs. (6) The world this concept lives in and the five places it shows ("Carry it"). (7) The largest thing on the first screen (the headline, the form, the service list, the hours, a drawing or the phone); no two concepts share it, so the three really divide the screen differently. (8) A content map: each section with the visitor's question it answers and the owner's facts it uses. A fact fills one section and the others only point to it; the sections together are not the same few lines said three times. A trust trade has how it works, what each service is in one line, four to six questions drawn from the facts, and what to bring or not to send (the `checklist` piece turns a list of what to bring into something the visitor can tick and print; use it only when the visitor really has something to bring or prepare, and leave it out when the owner says nothing is needed). At most one of the three concepts may match the usual page.

## 5. Tests before the HTML

- **Swap test.** Put another business's name and facts into the concept. If it still works, it is generic. Rebuild it from a fact.
- **Squint test.** Imagine the three pages blurred to a few blocks. They must differ in layout skeleton and in at least two of type voice, colour logic, image method and density. A recolour is refused (`DESIGN_CLONED`).
- **Fact test.** Each concept names the fact it rests on.
- **Risk test.** At least one concept is one the owner did not expect but can defend with a fact.

## 6. Write the concept down

One sentence per concept for `design.concept`: the moment, the promise, the main decision. Tell the owner the three sentences in plain words once Studio is open.

## When it goes wrong

- A concept named by a mood, a trend or a price tier. Replace it with a moment.
- Three pages with the same sections in another order.
- A concept that needs a photo, a figure or a promise you do not have. Redesign it without them.
- All three equally safe. Push one of them until it is a real choice.
- Starting HTML before the tests pass. The check can find a failed contrast, not a failed idea.
