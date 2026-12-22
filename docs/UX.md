# UX brief

Work to this when changing anything a person sees. It comes from an expert walkthrough of the app on 22 December 2026,
using a real ten-item wardrobe on an iPhone 13 size screen (390 px wide) and a 1280 px laptop. It has not been tested
with other people, so treat the priorities as informed judgement and update them when real use says otherwise.

## Who it is for

One person cataloguing their own clothes, mostly on a phone, often with one hand, often in poor light.
**Their stated goal is to put in as little as possible.** Every screen is judged against that first.

Main jobs, in order of frequency:
1. Look through what I own and find something.
2. Add several items quickly.
3. Fix the one thing the app got wrong, or add a size.

## Principles

1. **The app does the work.** Never ask for something the photo can answer. A blank is better than a wrong guess.
2. **Look first, edit second.** Opening an item shows it. Editing is a separate, deliberate step.
3. **Only interrupt when it matters.** Ask for a check only when the person can see and fix the problem.
4. **Never lose anything silently.** That covers edits, uploads and images already paid for.
5. **The picture says what it is.** The owner asked for no text descriptions. Tiles are pictures only, apart from a short status such as
   "Check". Never add names, captions or descriptions to them. The name appears once an item is opened, and is always there for
   screen readers and search.
6. **Plain British English.** Say what happened and what to do next. No model names, scores or checker wording.

## Naming standard

`[team or brand] [main colour] [type]`, in sentence case: "Vans black trainers", "Barnsley FC red football shirt", "Brown shirt".

- The rule and every list live in `src/names.ts`. Do not build names anywhere else.
- The type decides the category. People never choose a category separately.
- The name follows edits to team, brand, colour or type until the person writes a name of their own. Never overwrite that one.
- To add a type, add it under one category in `TYPES`. Do not let the AI invent types.

## What already works: keep it

Picture-only tiles, selecting many photos at once, saving without a form, carrying on after the page is closed, pictures on white, square
tiles three across on a phone, empty categories hidden, and 44 px controls.

## Work list

Do these in order. Each is a separate change, finished only when its "Done when" is true.

### P1: gets in the way of the main jobs

**1. Open an item to a view, not a form.**
Found: tapping a tile opens 10 fields and 6 buttons. On the phone that is 1.9 screens tall.
Do: show the large image, name, and only the details that have values. One "Edit" button opens the form.
Done when: an item can be viewed on a phone with no form fields and no scrolling to reach "Edit".

**2. Keep "Save" in reach and protect edits.**
Found: on the phone "Save" sits about 1,200 px down a 664 px screen. "Close" throws away typed changes without a word.
Do: pin the action bar to the bottom of the editor. If something changed, ask "Save changes?" with Save, Discard and Keep editing.
Done when: Save is visible at every scroll position with the keyboard closed, and no route out (Close, Escape, back) loses typed text silently.

**3. Make size a one-tap job.**
Found: no item in the real wardrobe has a size, though size was asked for. Adding one means open, scroll, type, scroll, save.
Do: offer size buttons suited to the category (XS to XXL for tops, UK 3 to 13 for shoes, waist and leg for trousers), with the
last size used for that category first. Save at once, with Undo. Offer the same for several items at once.
Done when: a missing size can be added in two taps from the open item, without the keyboard.

**4. Give photo advice at the moment it helps.**
Found: the advice appears only while the wardrobe is empty, so it is gone after the first upload. Real photos then had legs,
hands, dim light and blue tints, and no labels.
Do: tapping "Add photos" opens a small sheet with three short tips (whole item in daylight, shoes off and side-on, label straight after)
and two buttons, "Take photos" and "Choose photos". Let people hide the tips.
Done when: the tips can be seen with a full wardrobe, and hiding them is remembered.

### P2: makes it noticeably easier

**5. Show progress in one place.** Found: a notice, a tile badge and faded tiles all report progress separately, and the "All uploaded"
notice stays until reload. Do: one line, "Preparing 3 of 6. You can close this page.", which goes when finished. Failed uploads stay
listed with "Try again". Done when: a failed upload can be retried without choosing the photo again.

**6. Make "Check" specific.** Found: the note shows raw checker text, such as missing cuff buttons, that may itself be wrong. Do: show the
photo and the new image side by side and ask "Does this match?" with "Yes", "Try again" and "Use my photo". Put the checker's text behind "Details".
Done when: a flagged item can be settled in one tap after opening it.

**7. Group the image actions.** Found: "Show original", "Redo image" and "Use real photo" carry equal weight, and nothing says that
redoing costs about 5 to 10 cents. Do: tap the image to compare with the original; put the other two under "Change image", with the cost
beside "Redo". Done when: nothing that costs money can be started without its cost being visible.

**8. Show only the details that apply.** Found: a cap is asked for a fit and trainers for a team. Do: hide Fit for shoes and accessories, and Team for anything but sports shirts. Done when: no item shows a
detail that makes no sense for that type.

**9. Help people find things as the wardrobe grows.** Found: filters already run off the phone screen (626 px in a 358 px space) with
nothing to show there is more. Do: fade the cut-off edge, and add search over name, brand, team, colour and size once there are more
than 20 items. Done when: typing "red" or "nike" narrows the grid at once.

### P3: polish

**10. Undo instead of confirm.** Replace the browser's delete pop-up with instant removal and a 10 second "Undo".
**11. Feel like an app.** Add a home screen icon, name and theme colour. If the sign-in has expired, show a "Sign in again" button.
**12. Finish keyboard and screen reader support.** Opening an item puts focus on "Show original"; put it on the item's name, and return it to the
tile on close. Announce finished items once, not on every refresh.

## Not now

Outfits, wear tracking, sharing, and dark mode. Each needs a decision from the owner first.

## Checks for every UI change

- Try it at 390 px and 1280 px wide with at least ten items, including the longest name, "Barnsley FC red football shirt".
- No sideways page scrolling. Controls at least 44 px. Text contrast at least 4.5:1. Everything works by keyboard with visible focus.
- Try it empty, loading, failed, offline and with one flagged item.
- Count the taps and typed characters for the job you changed, before and after. Neither may go up.
- Use a local copy for testing, never the live wardrobe. Image generation costs money, so stub it unless the change is about images.
