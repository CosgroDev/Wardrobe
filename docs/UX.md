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

## What was built from the first review, and must stay true

All twelve jobs from the December 2026 review are done. Treat each line as a rule: a change that breaks one is a regression.

1. **Items open to a view.** Large image, name, one line of facts, no form fields. "Edit" is reachable without scrolling on a phone.
2. **Save is always in reach, and edits are safe.** Cancel, Escape and the back button all ask before typed changes are lost.
3. **A size takes two taps.** Buttons suit the type, the last size used comes first, it saves at once and can be undone. Inside a category,
   "Add missing sizes" does several items together. Never chase a size for accessories.
4. **Photo tips appear when adding photos** and can be hidden for good on that device.
5. **Progress is one line** that clears itself. Failed uploads stay listed and can be retried without choosing the photo again.
6. **A flagged item asks one question,** with both pictures side by side. Checker wording stays under "Details". Only an explicit answer
   clears the flag; editing or sizing the item does not.
7. **Costs are shown before they are spent,** on every control that can start one. The previous image is kept and can be brought back.
8. **Only details that apply are shown.** No fit for shoes and accessories; team only for sports shirts.
9. **Filters show there is more to scroll to,** and search appears from 21 items.
10. **Deleting can be undone for 10 seconds** instead of asking first.
11. **It installs like an app,** and an expired sign-in offers "Sign in again".
12. **Focus goes to the item's name on opening and back to its tile on closing.** Finished work is announced once.

## Will it fit?

1. **The answer comes first,** as one sentence with a size. The table, screenshot and seller's notes stay under "Details".
2. **No answer until the numbers are confirmed.** A misread chart could mean buying the wrong size. Confirming is one tap.
3. **The closest measured item is chosen automatically:** same type, then same category, then most measurements in common. It can be changed.
4. **Typed numbers save themselves,** including when the screen is closed. A width that can only be all the way round is halved, and the
   app says so.
5. **Measuring is only offered on things that fit well.** "How does it fit?" is one tap, and is asked once for something bought after a check.
6. **What is bought goes into the wardrobe in one tap,** from the shop's picture and with its size. Once bought, that button comes first and
   the comparison moves under "Details". "I didn't buy it" undoes an accidental tap.
7. **"You already own something like this" shows pictures, not names,** and only when both type and colour are known to match. It informs; it
   never changes the answer.
8. **Say which picture is shown.** One from a shop is "the shop's picture", never "your photo".
9. **A failed second reading keeps the first one's numbers.**
10. **Only tops, trousers and shorts.** Say so plainly for anything else rather than guess.

## Still to find out

- Whether pictures of someone wearing the item, or showing several colours, give a good wardrobe image. Only one shop picture has been tried.
- Whether real shop screenshots are read as well as the test charts, especially long or blurred ones.

- Whether the home screen icon loads on a real iPhone, since it sits behind the sign-in.
- Whether the shoe sizes should start nearer the owner's own before a first size is saved.
- How it feels with real use. Ask the owner what still annoys them before adding anything.

## Not now

Outfits, wear tracking, sharing, and dark mode. Each needs a decision from the owner first.

## Checks for every UI change

- Try it at 390 px and 1280 px wide with at least ten items, including the longest name, "Barnsley FC red football shirt".
- No sideways page scrolling. Controls at least 44 px. Text contrast at least 4.5:1. Everything works by keyboard with visible focus.
- Try it empty, loading, failed, offline and with one flagged item.
- Count the taps and typed characters for the job you changed, before and after. Neither may go up.
- Use a local copy for testing, never the live wardrobe. Image generation costs money, so stub it unless the change is about images.
