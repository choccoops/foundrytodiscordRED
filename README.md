# Foundry to Discord RED

**Foundry to Discord RED** is a fork of [Foundry to Discord](https://github.com/therealguy90/foundrytodiscord) by **loki123** that mirrors Foundry VTT chat to a Discord webhook, with first-class support for the **Cyberpunk RED** system ([`cyberpunk-red-core`](https://gitlab.com/cyberpunk-red-team/fvtt-cyberpunk-red-core)) and for the chat cards of a set of companion modules.

It keeps everything the original module does (chat mirroring with edits/deletions, rolls, Send-to-Discord buttons, threaded scenes, auto-ping, server status, login alerts, the API, and the parsers for PF2e, SF2e, PF1, DnD5e, Fabula Ultima and Cosmere RPG) and adds:

- **Cyberpunk RED system cards as rich embeds** (see below).
- Embeds can carry their own colour (Cyberpunk RED red by default, distinct colours for critical successes / failures, critical injuries, NET actions and death saves).

> **This fork replaces the original module.** It keeps the module id `foundrytodiscord` so your existing settings, webhooks, message links, flags and macros using `game.modules.get('foundrytodiscord').api` keep working. Uninstall/disable the original "Foundry to Discord" before installing this one; the two cannot be installed side by side.

## Credits and license

- Original module: [Foundry to Discord](https://github.com/therealguy90/foundrytodiscord) by loki123 — please consider supporting the original author on [ko-fi](https://ko-fi.com/loki123).
- Cyberpunk RED support and fork maintenance: choccoops.
- Licensed under the MIT License, same as upstream — see [LICENSE](LICENSE).
- Cyberpunk RED is a trademark of R. Talsorian Games. This is an unofficial fan project, not affiliated with or endorsed by R. Talsorian Games or the Cyberpunk RED Foundry system team.

## Compatibility

| | |
|---|---|
| Foundry VTT | v13 |
| Cyberpunk RED system | `cyberpunk-red-core` 0.93 (verified on 0.93.3; recommended, not required) |
| Other systems | Everything upstream supports keeps working |

On Foundry v12 with Cyberpunk RED 0.92, stay on 4.0.1-red.1.

## Installation

In Foundry: **Add-on Modules → Install Module**, paste this manifest URL and click **Install**:

```
https://github.com/choccoops/foundrytodiscordRED/releases/latest/download/module.json
```

Then enable **Foundry to Discord RED** in your world and follow the [Setup](#setup) section below (create a webhook, set the Webhook URL / Roll Webhook URL and your public Invite URL).

## Cyberpunk RED system cards

Cyberpunk RED renders every roll into the chat card itself (it never attaches Foundry Roll objects), so this fork reads the rendered cards and turns each one into an embed that reads like the card in Foundry:

| Card | What the embed shows |
|---|---|
| Stat, skill and role ability rolls | Roll name, total, d10 result, **critical success (exploding 10) / critical failure (imploding 1)** with the extra die, stat / skill / role breakdown, modifier list, LUCK spent |
| Attacks: single shot, aimed shot, autofire, suppressive fire | Weapon, fire mode, ammo type, aimed location, total, crits, breakdown |
| Damage | Damage total, the d6 faces, **critical injury (two or more 6s) with the +5 bonus damage**, autofire multiplier, aimed location, armor ablation, armor-ignoring / non-lethal ammo, targeted tokens |
| Damage application | Who took the damage, HP (or REZ) reduction, location, damage rolled / armor SP / headshot doubling / damage reduction, armor ablation, shield damage |
| Critical injury table roll | Injury name, table, roll |
| Death save | Success / failure, roll, BODY and death-save penalties |
| Initiative, Facedown, Humanity loss | Total, die and breakdown, cyberware name for humanity loss |
| Netrunning: interface abilities (Zap, Pathfinder...), program attack/defense, Black ICE / Demon stat rolls, program damage | Ability / program, program class, total, crits, breakdown, NET damage |
| `/red` base rolls | Formula, description, dice, modifiers |
| Item cards | Item name, type and description (respects "Show chat card descriptions") |

### Where the cards go

The world setting **Send Cyberpunk RED rolls to the Roll Webhook** (on by default, shown in Cyberpunk RED worlds) routes dice results (the system's roll cards and the dice results of the supported modules) like this:

| Webhook URL | Roll Webhook URL | Roll cards go to | Other cards go to |
|---|---|---|---|
| set | blank | main Webhook | main Webhook |
| set | set | Roll Webhook | main Webhook |
| blank | set | Roll Webhook | (not posted) |
| blank | blank | (not posted) | (not posted) |

With the setting off, every Cyberpunk RED card goes to the main Webhook (the previous behaviour). Threaded Scenes apply as usual (roll thread / chat thread). Edits always go to the webhook the message was first posted to.

Plain Foundry rolls (`/r 1d10`), and rolls in other systems, go to the Roll Webhook if one is set and to the main Webhook otherwise. To keep dice out of Discord, turn off **Send rolls to Discord**: no roll is posted then, to either webhook, and the other cards still are. Without a Roll Webhook, a plain roll that only GMs can read is never put in the main channel, whatever *Ignore whispers* says.

Visibility follows the upstream settings exactly like the other system parsers:

- **Show formula / Force show rolls**: dice faces and stat/skill breakdowns of GM/NPC rolls are hidden unless *Force show rolls* is on (totals and critical calls are always shown, as on the Foundry card).
- **Blind rolls** only post "Blind Roll" with no result, since Cyberpunk RED hides blind cards from players. Whispers follow the *Ignore whispers* setting.
- **Hidden names**: see [below](#hidden-names).
- **Polyglot**: languages are read from Polyglot's language provider or, failing that, from the actor's `Language (X)` skills.

## Avatars

Discord shows a picture beside each message. The world setting **Avatar picture** picks it: *Character portrait* (default), *Token image*, *User avatar* or *None* (the webhook's own). With *Character portrait*, the first of these Discord can use is taken:

1. the portrait of the speaking token's actor, then the token's image;
2. the portrait of the actor in the message, then its token image;
3. for a post out of character, the portrait of the user's assigned character;
4. the user's avatar;
5. the module's default picture.

*Token image* tries the token before the portrait. Neon Chat narration has the **Narrator picture**. Speakers whose name is hidden, and notices posted under a name of their own with no character behind it, have the default picture, unless the module that posts them [brings one](#a-picture-for-your-modules-messages).

**Discord fetches the picture from the internet**, so it needs a public address:

- An image that already has a full address (The Forge's Assets Library, `https://assets.forge-vtt.com/...`) is used as it is.
- Any other image gets the *Game Invite URL* in front of it, or, without a usable one, the address Foundry is open at in the browser that posts.
- Addresses on your own machine or home network (`localhost`, `192.168...`) are never sent. With nothing else, the message goes out without a picture, and Discord shows the webhook's own.

PNG, JPG, GIF and WebP are used. SVG icons (Foundry's and Cyberpunk RED's defaults), AVIF and video tokens are passed over for the next picture on the list. Discord doesn't document which formats it takes here: if WebP portraits don't show up for you, use PNG or JPG. Editing a message doesn't change its picture on Discord.

### A picture for your module's messages

A message with only a `speaker.alias` (a weather service, a shop) can bring its own picture:

```javascript
ChatMessage.create({
    content,
    speaker: { alias: "Night City Weather Service" },
    flags: { foundrytodiscord: { avatar: "modules/my-module/assets/weather.png" } }
});
```

`flags.foundrytodiscord.avatar` is a full address or a path in Foundry's files (`modules/<id>/...`), under the rules above: a public address, and PNG, JPG, GIF or WebP. It's ignored when the message has an actor or token, or when **Avatar picture** is *None*. Foundry to Discord doesn't have to be installed for the flag to be set.

Without the flag, `data-discord-avatar="..."` on the card's outermost element is used, then an `<img>` that element starts with.

## Card icons

Discord can't show the Font Awesome icons in chat cards, so `<i class="fa-solid fa-cloud-rain"></i>` is posted as 🌧️. Icons without a fitting emoji are left out, and so are those on buttons, links and inline rolls. Neon Combat Manager's cards are posted without icons. The world setting **Turn card icons into emoji** turns this off. The list is in `scripts/helpers/emojis/icons.mjs`; a module can add to it:

```javascript
Hooks.once("ready", () => game.modules.get("foundrytodiscord")?.api?.addIconEmojis?.({ "fa-dragon": "🐉" }));
```

## Hidden names

A speaker whose name players can't see is posted as "Unknown" with part of an id: with the Anonymous module, whoever it hides; without it, tokens whose *Display Name* isn't "Hovered by Anyone" or "Always for Everyone", unless players own them. **Force show names on Discord** turns all of this off.

- Cards and rolls: the names of the speaker and of every other such token on the scene are replaced in the whole embed, damage targets and attack results included.
- Emotes: the name Foundry puts in front is replaced.
- What people type is otherwise left alone, as are narration, Night City Messenger, Neon Hub and calendar cards: a name in there was written to be read. (Anonymous also replaces the speaker's own name in them.)

## Supported modules

Cards from these companion modules are recognised before the system cards and turned into embeds in the module's own colours (buttons, portraits and other Foundry-only chrome are stripped):

- **Neon Combat Manager**: its chat cards (Raising the Stakes and Plot Die results, Chain Reactions, Tarot Criticals, Quickhacking, rides and chases, Neon Arsenal area attacks and Evade/Tank defenses, Humanity Loss, gear, conditions, death saves, hazards and the rest of its notices), plain rolls and narration. Neon Arsenal's hit/miss lines against each target's DV, which the module only draws at render time, are added to Cyberpunk RED attack embeds, as is a "Riding the Edge" note when LUCK was spent on a roll. **Neon Chat** formatting (bold/italic/underline/strikethrough, spoilers, quotes, headings, small text, code blocks, masked links, numbered lists) is converted back to Discord markdown. The real card of a masked occupant roll (the one that names who's aboard) is never posted.
- **Neon At Home**: maintenance and repair verdicts (roll vs DV), malfunctions and salvage perils, downtime, loadout and cyberware notices, Biomonitor and Relic 2.0, Perk Tree / Spend IP, Deep Dive NET architecture checks (passkeys redacted), Trace & Heat, and Patchwork social cards. Bulletin Board secrets are never posted.
- **Neon Hub** (and **Neon Hub: Full Borg**): Headquarters months and purchases, lifestyle bills, art and Humanity cards, household rent pools, Street Cred and Role Perks, gigs, screamsheets, the street feed, modular weapons and Go Metal reports. Its **built-in calendar** posts group dates, rent day, the weather forecast and downtime.
- **Neon Market**: buy and sell receipts (items, totals, balance), clinic and tech-shop services with their check, verdict and fee, and Tech Upgrade stock (GM-only, so not posted).
- **Night City Messenger** (v2.6.1): shared messages arrive as in-world emails (sender, recipient, subject, body). Encrypted blocks and credentials are never forwarded.
- **Cyberpunk Calendar** (standalone module): "Show date in chat" date cards.

## Privacy

- GM-only and blind cards are **not posted at all**: blind messages, and messages whispered only to GM users (Cyberpunk RED GM/blind rolls, companion module cards meant for the GM). A stub would still tell players the GM did something secretly.
- Other whispers follow the upstream **Ignore whispers** setting.
- **Conceal Message** takes the message off Discord, and **Reveal Message** puts it there. With *Ignore whispers* off, whispers are posted, so a concealed message stays there, except GM-only Cyberpunk RED and companion module cards.
- **With no GM online** a player's browser does the posting (*Allow no GM*), and it only posts what that player can read in Foundry: never a whisper or a private roll between others, whatever *Ignore whispers* says.
- With *Enable "Send to Discord" for everyone* on, players can send on messages they can read, images and journal pages. With it off, those buttons are the GM's alone.
- A player's message can't pull in what they aren't allowed to read: `@Embed` isn't filled in for players, and the *Auto-Embed UUID* option follows the author's permissions.

## Development: tests

The tests have no dependencies. In Node 22:

```bash
npm test
```

This runs the parser harness (`tests/harness.mjs`) on a small stand-in DOM, then picture addresses (`tests/avatar.test.mjs`), size limits (`tests/limits.test.mjs`), the buttons and forms (`tests/ui.test.mjs`) and what each browser at a table sends (`tests/player.test.mjs`). The harness also runs in a real browser, which is the reference if the two ever disagree:

```bash
cd path/to/foundrytodiscordRED      # repository root
python3 -m http.server 8000
# open http://localhost:8000/tests/harness.html
```

The page stubs the Foundry globals the parser uses, imports `scripts/systemparsers/cyberpunk-red-core.mjs`, runs every fixture listed in `tests/fixtures/index.json` and shows a results table. A JSON summary (`{passed, failed, failures}`) is printed in the page and exposed as `window.__results`.

`tests/fixtures/system-cards@0.93.json` is generated, not written by hand: `tests/build-red-fixtures.mjs` runs Cyberpunk RED's own roll classes and chat templates with fixed dice. For a new version of the system, rebuild it and run the tests:

```bash
node tests/build-red-fixtures.mjs <Cyberpunk RED repository> <folder of the handlebars package>
```

`system-cards.json` has the cards of Cyberpunk RED 0.92, which can still be in a world's chat log. The other fixtures are hand-rendered chat cards (`tests/fixtures/<module>.json`):

```json
[ { "name": "skill roll, crit success",
    "message": { "content": "<div class=\"rollcard\">...</div>", "flavor": "", "flags": {}, "speaker": {"alias": "V", "actor": "pc1"}, "rolls": [], "whisper": [], "blind": false, "author": "player1" },
    "settings": { "forceShowRolls": true },
    "expect": { "handler": "cyberpunk-red-core.skill-roll", "embeds": 1, "titleIncludes": "Handgun", "textIncludes": ["30", "Critical"], "textExcludes": ["<div"] } } ]
```

`"handler": null` with `"embeds": 0` asserts that a message is *not* claimed; `"suppressed": true` asserts that a handler claimed it and nothing is posted (the harness also checks that `parseMessage` returns no request); `"roll": true|false` asserts whether the card counts as a dice result for the Roll Webhook. The harness also runs a webhook routing matrix (rows "(routing matrix)"). Optional keys: `users` (`[{"id": "gm1", "isGM": true}, {"id": "p1", "isGM": false}]`, served by the `game.users` stub so GM-only whispers can be tested), `settings` (module setting overrides), `anonymous` (`{"hidden": ["npc1"], "name": "Unknown NPC"}` to simulate the Anonymous module), and `formattedContentIncludes` / `formattedContentExcludes` (checked against `parser.formatText(message.content)`). Stub actors: `pc1`, `pc2` (player-owned), `npc1`, `npc2`; stub users: `gm`, `player1` (default author).

### Adding card handlers

Card handlers live in `scripts/systemparsers/cpr/` and are registered in `scripts/systemparsers/cpr/registry.mjs` (earlier modules take precedence; the Cyberpunk RED system cards come last). Each module exports `handlers` (`{ id, test(message, doc), async build(message, doc, parser) }`) and optionally `htmlTransforms`. A handler may declare `roll: true` (or `roll: (message, doc) => boolean`) for dice results. `build` returns an array of embeds, `[]` to let the next handler try, or `false` (`SUPPRESS` from `cpr/util.mjs`) to post nothing at all; `isGmOnly(message)` in the same file tells whether players can see a message. A handler that throws is logged and skipped, so it can never stop a message from being posted.

---

# Upstream documentation (Foundry to Discord)

The documentation below is the original Foundry to Discord README and applies to this fork as well (install this fork with the manifest URL above instead of searching the package list).

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/C0C0OL95Y)

# Foundry to Discord

A lightweight FoundryVTT module that sends all FoundryVTT messages to a Discord webhook. It has the capability to edit AND delete messages in real-time, making it great for play-by-post-style campaigns, logging, and more! Read the full features below.

**System Support:**
- Pathfinder Second Edition
- Starfinder Second Edition
- Pathfinder First Edition
- ProjectFU (Fabula Ultima)
- Cosmere RPG 
- DnD 5e

While it will work with other systems, the extent of compatibility may vary. Regular chat, chat cards, and rolls seem to work just fine on most other systems.

## How does it work?

Foundry to Discord works by transcribing ChatMessages and sending them through the webhook. Because every system has its own formatting and style of messages, this means that custom parsers have to be made for each system. Most common system formats are supported by the module to cover a wide range of ChatMessages through a generic parser used by the entire module, but anything that doesn't conform to those common formats will either not be caught by the module or simply parsed incorrectly.

### What it Supports

**Anonymous:**
- Mimics the behavior of "anonymous" actors, including using replacement names for descriptions and message aliases.
- To avoid Discord grouping up same-named messages, it sends the token ID to Discord with the replacement name (e.g., "Unknown NPC (V73O****)").

**Polyglot:**
- Detects the languages known by players and sends languages they don't know to Discord as jumbled letters.
- Adds options for the GM to specify which languages the module will "understand".

**Chat Media / Chat GIFs / Similar Modules:**
- Sends image, video links, and uploaded images to Discord.

**Monk's Token Bar:**
- Supports Contested Rolls, Roll Requests, and Experience cards.

**Forien's Quest Log:**
- Adds a button to the window of a Quest that allows the details to be sent to Discord.

**Pf2e Toolbelt:**
- Target damage helper save results are displayed if they're from a player.

**Midi QOL:**
- Edits Mergecards in real-time.

## Known Issues:
- Foundry to Discord uses the same enrichers that a system uses for ease of parsing custom inline rolls and the like. This means that notification warnings or console errors may be doubled if the enricher throws them at you. Not a huge issue, but it's something.
- There's a very low chance that a midi-qol mergecard might not be parsed properly. I do not know the cause of this, and it is *almost* always the first mergecard the module encounters. Subsequent ones are fine... for some reason. If this ever happens to you, you can try resending the message by right-clicking on the message in Foundry and clicking "Send (Main Channel)".

## Frequently Asked Suggestions:

**How about adding more webhooks so I can have the chat stream to two servers?**
- Rate limiting is the main limiting factor in this. Modules like midi-qol are already pushing the rate limit as it is (mergecards edit the same message about 5 or 6 times in less than a second). Adding more webhooks is just going to make the module slower to respond (messages won't be lost to the rate limits because of the queueing system Foundry to Discord implements). However, you're free to do anything with Foundry to Discord, and that includes making a copy of it on your machine, changing the package names to something different, and setting it up as usual. This will allow you to have two different channels with different settings, mirroring the same chat, but it's obviously not recommended to do so, and I won't be supporting the use of two or more instances of the module.

**Sending statblocks to Discord**
- Every actor structure is different. While I would love to do this, it's simply a matter of maintaining sheet parsers for every system I'll support, and it's a one-man team over here. I advise you to make a macro for your system using the API and share it around to folks who want this sort of functionality.

## Setup

1. Create a Webhook in your Discord server and specify the channel to output chat to. Copy the Webhook URL; you'll need it later.
    - Server Settings (or channel settings) > Integrations > Webhooks > [New Webhook]
    - Set the webhook name and channel to post to.
    - [Copy Webhook URL]
   
   *NOTE:* If you plan on having different Foundry Worlds post to separate Discord OR a separate channel for Rolls, you'll need additional Webhooks.

2. Add the module to FoundryVTT.
    - Add-on Modules > Install Module > Search for Foundry to Discord

3. Open Foundry and enable the module.
    - Game Settings > Manage Modules

4. Configure the module settings in Foundry.
    - Game Settings > Configure Settings > Foundry to Discord
    - For the Invite URL, make sure your address is public. Use a tunneling software if you can't forward ports. Do not include /join, only the first part of the URL is needed.

Follow the hints provided by the settings, and use the webhook link from your channel as the Webhook URL. Also, ensure your invite URL is public, which means you'll need to be port-forwarded as usual. If you can't forward ports due to limitations, you can use a network tunnel to expose your port to the internet. [Tailscale](https://www.reddit.com/r/FoundryVTT/comments/15lt40x/easy_public_foundry_vtt_hosting_using_tailscale) is recommended for this purpose.

**FAQ: Is the Invite URL necessary for the module to work?**
- The full features **require** a public invite link to be added to the config. Otherwise, Discord can't access images located on your server for avatars and etc. This should be done manually, since some people use network tunneling software to expose a port to the public internet. For Forge users: use your forge-vtt.com link, and set your game to public, so this module can pick up images from your server.

---

### Full Features:

#### Chat Mirroring

Publicly-seen messages are sent to Discord while **attempting to block as much metagame data as possible**, depending on your other modules that may change how ChatMessages display information. This works well with the "anonymous" module.

Screenshots are from a Pathfinder Second Edition game. Compatibility with other systems may vary, but regular rolls, regular chat cards (using foundry's native .chat-card CSS styling), and chat will work fine on ANY system.
On DnD5e, roll cards from midi-qol are also supported.

Do note that this follows message deletions as well. If a message is deleted in Foundry, it will also be deleted in the channel. Although this can be disabled in the config, it is recommended to keep it on for any "oopsie" moments. When clicking on Reveal Message or Hide Message, it will also mirror it onto Discord, unless you have Ignore Whispers turned off, in which case whispers will always be displayed.

Clearing the chat log via the button **does not** delete any of your Discord messages, unless there are 10 or less messages in the chat log, as the module will automatically detect a deletion of more than 10 ChatMessages and cancel deleting the corresponding messages on Discord. Similarly, using ChatMessage.deleteDocuments on more than 10 ChatMessage objects will trigger the same detection system. 
**NOTE:** I recommend disabling message deletions when clearing your chat log still, as there is an uncommon bug where the messages get deleted anyways. I don't know the cause of this, as it is seemingly random, and I have not been able to replicate it through testing.


**Enhance your chat mirroring experience by enabling custom emojis! Go to the config and turn on "Use External Emojis". Webhooks use `@everyone` permissions, so make sure to enable `@everyone` to use external emojis on your server.**

![image](https://github.com/therealguy90/foundrytodiscord/assets/100253440/78bd2264-1d7d-497a-acce-031b4ea468c8)
![image](https://github.com/therealguy90/foundrytodiscord/assets/100253440/9f228ea5-3849-41cf-91c6-4063505129aa)
![image](https://github.com/therealguy90/foundrytodiscord/assets/100253440/4e981c36-80e5-4981-a50c-3d882e652428)


#### Send to Discord

Journal Entries, Image Popouts, and even individual chat messages have a "Send" button on the window header or on the chat message context menu, either to the Main Channel webhook, or a separate Player Notes webhook. Journal Entries will send the current page you're looking at. 

#### UUID Tag Auto-Embeds

Messages containing UUID tags of items or journal entriess will automatically show the description of the item or the contents of the journal entry.

![image](https://github.com/therealguy90/foundrytodiscord/assets/100253440/e61d0fe9-3ef4-4c0b-b90f-dcec164815d2)
![image](https://github.com/therealguy90/foundrytodiscord/assets/100253440/2f9fa584-5e40-4da0-8898-40227f4f8164)


#### Threaded Scenes

Discord threads are supported by Foundry to Discord by adding a `?thread_id` query parameter to your webhook URL, but one application of threads is the **Threaded Scenes** feature. Select a Scene in your world, and paste your Thread ID into the boxes. When this feature is used, all message traffic that is found in one scene is automatically sent to the corresponding thread.

![Threaded Scenes Example](https://github.com/therealguy90/foundrytodiscord/assets/100253440/c11578ba-5e52-4baf-b4ce-e6476cebcc20)

#### Auto-Ping

Map a keyword to ping a user from Foundry without having to tab out to Discord!

![image](https://github.com/therealguy90/foundrytodiscord/assets/100253440/36529bf7-9c1e-4855-9e01-19ec7c4138d2)
![image](https://github.com/therealguy90/foundrytodiscord/assets/100253440/e881517a-d1da-4108-a401-ff72a9c8a2c8)
![image](https://github.com/therealguy90/foundrytodiscord/assets/100253440/e0686c9a-d4c7-46eb-8038-093e6b09b1a5)


#### Server Status Message

Allow your players to check if your world is online by setting your server status as ONLINE in your Server Status Message when a GM logs in. To indicate it's offline, have a GM type "ftd serveroff" in your world chat OR assign a hotkey to do this in your control settings. Enable this feature in the config with a step-by-step tutorial. Note that this feature is only available for your main Webhook URL. Clicking on Return to Setup / Back to the Forge (for Forge users) also automatically sets the Server Status Message to Offline.

![image](https://github.com/therealguy90/foundrytodiscord/assets/100253440/02d34b9f-ead9-477e-aac4-5ffc44758821)

#### User Login Alerts

Toggle the module setting on to send an alert to your Discord channel whenever someone logs in to the server. The Server Status Message already indicates how many players are in the server, but this will alert you to when a certain user logs in to the server through your Discord channel.

![image](https://github.com/therealguy90/foundrytodiscord/assets/100253440/57f8f9c6-c3b2-4cce-bc6a-563146fca1f7)


#### The Foundry to Discord API

Foundry to Discord also lets you use its features externally with the API. You can use a macro to send to, edit, and delete messages from your Discord channel. A bit of JavaScript knowledge is required to use it.

**Usage**

Declaration:
```javascript
const ftd = game.modules.get('foundrytodiscord').api
```

**Starting from the v2.0.0 update, all API requests are properly rate-limited.**

Available methods:

```javascript

/**
 * generateSendFormData generates a Discord-compatible FormData object to use as the request body. 
 * @param {string} content - The text content of the message to send.
 * @param {Array} embeds - An array of embeds (max 10.) Default: []
 * @param {string} username - The username to be used on Discord. Default: game.user.name
 * @param {string} avatar_url - The URL of an image that the webhook will use as an avatar. Default: FoundryVTT icon.
 * @returns {FormData} - A Discord-compatible FormData object with the specified parameters.
 */
let myMessageContents = ftd.generateSendFormData("Hello, World!");

/**
* sendMessageFromID parses and sends a Foundry ChatMessage to a webhook via ID.
* @param {string} messageID - The ID of the ChatMessage in game.messages
* @param {string} hookOverride - Default: The WebHook URL or Roll WebHook URL you set in Foundry to Discord's settings. If this is overriden, the message will not be edited nor deleted by the module through Chat Mirroring.
* @returns {Promise<Response>} - The API response. To get the message object, use response.json()
*/
let response = await ftd.sendMessageFromID("ZwQpsUpdEbruORfF");

/**
 * sendMessage sends a message to Discord using a FormData object.
 * @param {FormData} formData - A Discord-compatible FormData object.
 * @param {Boolean} isRoll - Default: False. If this is true, your message will be sent to the Roll WebHook URL if hookOverride is not defined.
 * @param {string} sceneID - The ID of the scene, in the case of Threaded Scenes. Default: The currently viewed scene.
 * @param {string} hookOverride - Default: The WebHook URL or Roll WebHook URL you set in Foundry to Discord's settings.
 * @returns {Promise<Response>} - The API response. To get the message object, use response.json()
 */
response = await ftd.sendMessage(myMessageContents);

/**
 * editMessage edits a message from a webhook's channel via the Discord Message ID.
 * @param {FormData} formData - A Discord-compatible FormData object.
 * @param {string} webhook - The webhook link. You can get this via Response.url when a message is sent successfully.
 * @param {string} messageID - The Discord Message ID. You can get this via (await Response.json()).id when a message is sent successfully.
 * @returns {Promise<Response>} - The API response.
 */

const messageURL = response.url;
const message = await response.json(); //Returns a Discord Message Object
const myEditContents = ftd.generateSendFormData("Message is Edited!");
response = await ftd.editMessage(myEditContents, messageURL, message.id);

/**
 * deleteMessage deletes a message from a webhook's channel via the Discord Message ID.
 * @param {string} webhook - The webhook link. You can get this via Response.url when a message is sent successfully.
 * @param {string} messageID - The Discord Message ID. You can get this via (await Response.json()).id when a message is sent successfully.
 * @returns {Promise<Response>} - The API response.
 */
response = await ftd.deleteMessage(messageURL, message.id);

```

--------------------------------------------------

Foundry to Discord will always be free and open-source. While you can support me via [ko-fi](https://ko-fi.com/loki123), I will never lock away features for money. I'm no expert in making modules (I make mistakes sometimes :P), but I hope you enjoy using Foundry to Discord for as long as I can keep updating.

--------------------------------------------------

I have to thank caoranach for making DiscordConnect, as I did use some code from there to create Foundry to Discord, especially mimicking the options scheme of DiscordConnect, and of course, the same instructions to set it up.

If anyone wants to help with this project, you can talk with me on Discord @loki123. I'm always looking for help. If you want to port this over to a system you want, go ahead and open a PR! I'll help as much as I can.
