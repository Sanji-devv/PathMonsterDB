# PathMonsterDB

A free tool for people who run **Pathfinder (1st Edition)** tabletop games. It helps you find
monsters, change them, and make new ones, without doing the math by hand.

Open the app: **[https://158.51.78.172](https://158.51.78.172)**

---

## What is it for?

In a tabletop role-playing game like Pathfinder, one player is the **Game Master** (GM). The
GM tells the story and plays the monsters the other players fight. Every monster has a
**stat block**: a short card with its health, armor, attacks and special powers.

Writing these cards is slow. A small change, like making a monster stronger, changes dozens
of numbers that depend on each other. One mistake makes the fight too easy or too hard.

PathMonsterDB does this work for you:

- **It has every official monster in one place.** More than 8,800 creatures from the
  official books, searchable in a second.
- **It does the math.** Change one thing, for example make a giant stronger or give it a new
  skill, and every number that depends on it updates by itself.
- **It makes new monsters quickly.** Type something like "fire elemental cr 5" or "orc
  warband troop 4" and you get a ready-to-use monster that matches the official difficulty
  guidelines.
- **It explains the rules.** Click a spell, ability or skill on a card and its rule text opens.
- **It keeps your work.** Save your monsters, sort them into folders for each game night, and
  print them or save them as a picture or PDF.

---

## What you can do

### 1. Find a monster
Open **Bestiary** and search by name, or filter by difficulty, type (dragon, undead ...),
size or environment (forest, desert ...). Click a monster to see its full card.

### 2. Change a monster
Load any monster into the **Creator**. The card on the right is the real stat block, and it
updates while you type. For example:

- **Make it stronger or weaker:** change its abilities, size or level of power.
- **Use a ready-made variation:** one click turns a monster into a ghost, zombie, giant or
  fiery version (29 variations, called *templates*, and you can combine them).
- **Give it new skills or combat moves:** the game numbers change for you, and a small panel
  lists what each one does.
- **Add a special attack** like a breath weapon or trample: its damage and difficulty are
  worked out from the monster's own numbers.
- **Check the difficulty:** small colored labels under the difficulty rating (*CR*) show
  whether its health, armor and attacks are too low, right, or too high for that level.

### 3. Make a new monster or character fast
In **Quick Build**, type one line (a name, a kind and a level) and press Enter. You get a
complete monster or character to use as it is or to fine-tune.

### 4. Save, organize and share
Create a free account (just a username and a password) to save your monsters. Keep them
private or share them with everyone. Put them in folders ("Session 3", "Dragon cave") and
export them as **PDF**, **PNG picture** or **JSON** file, one by one or a whole folder at once.

### 5. Make it comfortable
In **Settings** you can make everything bigger or smaller, choose light or dark mode, pick a
paper style for the monster cards (33 styles), and more. It works on phones too.

---

## Words you will see

| Word | Meaning |
|---|---|
| **GM** | Game Master: the person who runs the game and plays the monsters. |
| **Stat block** | A monster's game card: health, armor, attacks, powers. |
| **CR** | Challenge Rating: how dangerous a monster is. Higher means harder. |
| **Bestiary** | A book (here, a database) full of monsters. |
| **Template** | A ready-made change you can put on a monster, like "ghost" or "giant". |
| **Feat** | A special skill a creature has, like "Power Attack" (hit harder, but less often). |

---

## Run it on your own computer

You only need **Python 3.8 or newer** (free, from python.org). Nothing else to install.

1. Download this project.
2. Open the project folder in a terminal and type `python main.py`.
3. Your browser opens the app. It works without an internet connection.

---

## License

Built for the Pathfinder 1st Edition community under the Open Game License (OGL). Pathfinder
is a registered trademark of Paizo Inc. The monster data comes from the open game content
published on d20pfsrd.com.
