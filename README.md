# Leonida map

A live GTA VI map and trainer for a jailbroken PS5, in your browser. Works well on both phone and PC. By [ReSo72](https://github.com/ReSo72).

![The map on a PC](docs/map.png)

| Map on a phone | Trainer on a phone |
|---|---|
| ![Map](docs/phone-map.png) | ![Trainer](docs/phone-trainer.png) |

- See where you are, your missions, 1,550 places and 566 secrets
- Teleport to any of them, to your waypoint, or to any point on the map
- Tick off the secrets you found and star the places you like
- Use the whole [OpenLeonidaMenu](https://github.com/jamesst20/OpenLeonidaMenu) from the Trainer tab, with search
- See a big picture of each car and weapon before you pick it, read from your own game
- Try on other people and animals, and go back to your character with one button
- Police near you on the map, with quick buttons for the wanted level
- Money, wanted stars and the time, as in the game

Everything runs on the PS5. Nothing goes over the internet.

## What you need

- A jailbroken PS5 with kstuff, an FTP server and the payload manager (pldmgr). Tested on firmware 14.40.
- GTA VI `PPSA38500`, version 01.002.001

## Setup

1. Download these three files from the [latest release](https://github.com/ReSo72/leonida-map/releases/latest):
   - [leonida-map.elf](https://github.com/ReSo72/leonida-map/releases/latest/download/leonida-map.elf): the map, runs on the PS5
   - [openleonidamenu.elf](https://github.com/ReSo72/leonida-map/releases/latest/download/openleonidamenu.elf): the menu, for teleport and the trainer
   - [tiles.bin](https://github.com/ReSo72/leonida-map/releases/latest/download/tiles.bin): the map pictures (82 MB)
2. Add the two `.elf` files in the payload manager. Keep their names.
3. Copy `tiles.bin` to `/data/leonida-web/` on the PS5 with any FTP program. Make the folder if it is not there.

You only do this once. After that everything runs on the PS5.

<details>
<summary>Or let a script do it (needs Python 3 on your PC)</summary>

Press **Code > Download ZIP** above, unpack it, and run this in that folder with the address of your PS5:

```
python setup.py 192.168.1.50
```

The script adds the map as `leonidaweb` in the payload manager.
</details>

## Play

1. Start `leonida-map` in the payload manager (`leonidaweb` if you used the script).
2. Start GTA VI and load your save.
3. Open `http://<address of your PS5>:8113` on your phone or PC and press **Load the menu**.

To update, do the setup again and restart the PS5.

## When something does not work

| | |
|---|---|
| The page does not open | Start the map in the payload manager again. Your phone has to be on the same network as the PS5. |
| The menu does not load | Walk around in the game first, then try again. The log is in `/data/openleonida/loader.log`. |
| The menu on the TV does not open | Press R3 and D-pad Right together. You can change the buttons on the page, in Trainer > Settings Menu. |
| "Close the menu on the TV first" | Some lists, such as the vehicles to spawn, can only be open in one place at a time. |
| The map is empty and blue | `tiles.bin` is not in `/data/leonida-web/`. Copy it there again. |

Use it in story mode, and keep a copy of your save.

## About the menu

`ps5/openleonidamenu.elf` is OpenLeonidaMenu by James St-Pierre and contributors, with some additions that let this
page use it. The normal version does not have them yet, so the page needs this one.

## Build it

With the [PS5 payload SDK](https://github.com/ps5-payload-dev/sdk) in `/opt/ps5-payload-sdk`, run `make`. The page is in
`web/`, the server that runs on the PS5 in `src/`.

## Credits

- [OpenLeonidaMenu](https://github.com/jamesst20/OpenLeonidaMenu): the menu, and the list of places and secrets (MIT)
- [gtadb.org](https://map.gtadb.org) and contributors: the map pictures ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), cut into tiles
- [Phosphor](https://phosphoricons.com): the icons of the trainer ([MIT](data/PHOSPHOR-LICENSE))
- [Archivo](https://github.com/Omnibus-Type/Archivo): the font ([OFL](https://openfontlicense.org))

The code is under the [MIT licence](LICENSE). Not connected to Rockstar Games or Sony.
