# Workspace

**Workspace** in the sidebar (or **Open Workspace** in the menu bar, ⌘O / Ctrl+O) opens a page for working on schoolwork: PDFs to write on, web pages like Google Docs and Desmos, and the AI, side by side. **Close**, Esc or another page in the sidebar goes back, and it opens again the way you left it.

## Panes

The workspace is made of panes, up to five, side by side or one above another: **PDF**, **AI**, **Web** and **Flashcards**. It starts as a PDF with the AI beside it.

- The ◫ and ⊟ buttons at the top of a pane split it to the right or down, × closes it, and the button with the pane's name changes what it shows.
- The lines between panes drag to make them bigger or smaller.
- A pane's top bar has arrows (← → ↑ ↓) for the ways there's another pane to go: one trades the pane's place with the pane next to it that way.
- Two PDFs can sit side by side, or a Doc next to Desmos with the AI beside them.
- In a narrow window the panes become tabs at the top.

## Writing on PDFs

**Open a PDF…** adds one; ClassDash keeps its own copy, so the file you picked is never changed.

- Write on it with the **Pen**, the **Highlighter** or **Text** (click where the text goes; Esc or clicking away finishes it, and clicking a text with the Text tool edits it), and take things away with the **Eraser**. Each has a few colors and three sizes.
- Undo and redo are ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Y), the keys P, H, T and E pick a tool, and zoom is ⌘+ / ⌘−, ⌘0 to fit the width, or a pinch on a trackpad.
- A PDF opens at its actual size (100%), smaller only if the window is too narrow for that. A pen or a mouse writes; a finger on a touchscreen scrolls.
- What you write saves itself as you go (and once more when you close the panel or quit), and the PDF is still there with it under **All files** the next time.
- **Export PDF** saves a copy of the PDF with your writing on it, ready to hand in: the original pages stay sharp and their text stays selectable.

- With [two computers synced](api.md#sync-between-two-computers), the PDFs and what's written on them are on both. An open one updates by itself when you write on it at the other computer. If you wrote on it at both while they couldn't reach each other, you get both: one stays as it is, the other becomes a PDF named "Worksheet (from *computer*)".

For now PDFs are added by hand; opening an assignment's attachment straight from the page comes next.

## Flashcards

A **Flashcards** pane holds decks of cards, for a class or on their own. **New deck** makes one; click a deck to write, paste, change, delete or review its cards.

- **Write** a card's front and back; Enter goes to the next box and then adds the card, so a whole list can be typed (Shift+Enter for a new line). Changing a card later doesn't start it over.
- **Paste cards** takes one card a line: `term, definition`, or with a tab between, the way spreadsheets and other flashcard apps copy them. Only the first comma or tab splits; put a side in "quotes" if it has a comma or a new line in it. It says how many cards it found and which lines it couldn't read before adding anything, and a card that's already there isn't added twice. **Export** gives the same text back to copy.
- **Review** shows the cards that are due, then the new ones: Space shows the answer, and 1 to 4 (or the buttons) say how it went. Each button says when the card would come back. Esc goes back; what you've answered is already saved.
- **Practice all** goes through every card, like before a test, without changing when they come back.

**When cards come back.** ClassDash uses SM-2, the method many flashcard apps are built on. **Again** keeps a card for later in the same review and starts it over. The first time you know a card it comes back in 1 day (4 for **Easy**), then in 6, and after that each interval is about 2.5 times the last. **Hard** makes it grow slower and **Easy** faster, up to a year. Missing days costs nothing: cards wait, and go on from the day you answer them. There are no streaks.

**Draft with AI.** If you've set up an AI, it can draft cards from up to 10 pages of a workspace PDF, or from notes you paste. The drafts are shown for you to fix and tick, and only the ticked ones are saved. It sees only that text, and it's told to use only what the text says and not to answer worksheet questions, but it can still be wrong, so check them. It uses the AI picked in the AI pane, except Claude Code, which ClassDash uses for chats only.

Decks stay on this computer. They aren't copied to a paired one yet: use Export and Paste cards to move them.

## Web pages

A **Web** pane shows a site from your bookmarks (in the Mac and Windows apps, not in a browser): Google Docs, Slides and Sheets, Word, PowerPoint and Excel on the web, and Desmos to start.

- It isn't a whole second browser, so there's no address bar: ☆ **Bookmarks** shows them again, **Bookmark this page** keeps the one you're on, **New bookmark** adds a site by its address, and × on a bookmark removes it. Back, forward and reload work as usual.
- You sign in to each site once, and that sign-in is the workspace's own: apart from Safari, and apart from the browser ClassDash checks your classes with.
- **Known limitation:** a few sites don't finish signing in through a school link hub in a web pane, such as ExploreLearning. Most sites work. Use your usual browser for the ones that don't.
- Downloads go to your Downloads folder.
- Closing the workspace closes its pages so nothing keeps running in the background; they open again on the same page next time.
- The **AI** button in a web page's bar says what the AI may see of it (see below).

## Focus timer

**Timer** at the top of the workspace runs a stretch of focus (25 minutes), then a break (5), with a long break (15) after four. It stays in the top bar whatever the panes show.

- **Start**, **Pause**, **Skip** (on to the next stretch) and **Restart** are in the panel it opens. The next stretch never starts by itself: a note at the top says the time is over, with a button to start the next one, and × puts the note away.
- **Lengths and sound** changes the minutes, how many focuses come before a long break, and turns on a soft sound at the end (off to start with). A new length counts from the next stretch if one is already running.
- **Working on** ties it to an assignment, if you want: the panel then shows how long you've focused on that one in total. Breaks and pauses don't count, and **Clear time** takes the total away. Without an assignment no time is kept.
- It goes by the clock, so it stays right if you close the workspace, reload, or the computer sleeps (a focus the computer slept through counts in full, but never more than its length). Every window of this ClassDash shows the same timer.
- The note and the sound are in the workspace: with the workspace closed the timer still runs, and the note is there when you open it again.

## The AI pane

The first time, the **AI** pane shows a short warning about what the AI is for and what it won't do, with a link to [Using AI with ClassDash](ai-use.md); **I understand** puts it away for good.

- **With a PDF open**, it asks about the PDF pane you last clicked. It sees the page you're looking at and what you typed on it, and it can look up the rest of your schoolwork by itself: your assignments and their instructions, announcements, your other PDFs, and your grades (with a local AI, or a cloud one ticked in the Grades center's box). Each PDF keeps its own chat until **Clear**.
- **With no PDF open**, it answers about your schoolwork in general (what's due, what the instructions say, what was posted) in a chat of its own.
- **Web pages** are off to it unless you say otherwise, with the **AI** button in each web page's bar:
  - **Off** (the default): the AI can't see the page.
  - **Text**: the AI can read the page's words; for a Google Doc, Sheet or Slides, the document's own text. Works with every AI.
  - **Image**: also a picture of what's showing in the pane, like a Desmos graph. Only for an AI that can see images (LM Studio and Ollama say which of their models can, and cloud ones all can); greyed out otherwise.

  The page only goes to the AI when it decides your question needs it, and it says so under the answer; nothing about the page is kept after. While a web page is the pane in front, a note in the AI pane says whether the AI can see it.
- It shows what it's looking at while it works, and what it looked at under each answer.
- **Hints only** is on by default for each chat: the AI helps you get there yourself (explains the idea, points to where the answer is, asks a guiding question, checks your attempt) instead of giving answers. Turn it off where you just want explanations.
- It can only read: it can't change, hide or turn in anything, and it never types into a page. The one exception is your bell times: ask it to fill them in from your school's bell schedule PDF and it saves them in Settings → Schedule, where you can check them and **Undo**.
- The button under the question box picks the AI, the model and how hard it thinks, for this chat and the Grades center's (see [AI](ai.md#picking-the-ai-and-model)).
- A local AI keeps all of this on your computer; a cloud one gets the page and whatever it looks up, after you've ticked its box in Settings → AI. Apple Intelligence only sees the page, since it can't look things up.
