# PF2e 7.14.0 for Foundry 13

## Public release

Start with fresh, disposable copies of the unpacked public [7.13.4](https://github.com/def-gu/pf2e-v13-backport/releases/tag/7.13.4) and official [8.7.2](https://github.com/foundryvtt/pf2e/releases/tag/pf2e-8.7.2) system archives. Opening LevelDB can change the input files. Set `FOUNDRY_APP` to the Foundry v13 application directory containing the package.json with classic-level. Use Node 22 or newer and an unused output path.

```sh
PF2E_BASE=work/7.13.4 node scripts/stage-release.mjs work/8.7.2 work/Data
FOUNDRY_DATA=work node --test scripts/test-v13.mjs
cd work/Data/systems/pf2e
python3 -m zipfile -c ../../../system.zip *
cp system.json ../../../system.json
```

The public build copies the previous system files except packs, then writes the new packs, runtime, missing assets and language keys. It excludes external modules. The previous system archive SHA-256 is `95608eab6cce651e622bf3598bc44b8f2cf90658021b10d25ff171307bfb2956`.

## Optional local overlay

Without `PF2E_BASE`, the script reads a disposable copy of a customized 7.13.4 installation under `$FOUNDRY_DATA/Data` including pf2e-ru 2.1.4 and updated dictionaries. This mode retains the local version and stages changed files only. Keep the output separate from the public build.

## Inputs and preparation

Use the [8.7.2 release](https://github.com/foundryvtt/pf2e/releases/tag/pf2e-8.7.2) system archive. Its SHA-256 is `488468285ac1b0bb637920399232e372d422f3aa793e7d119fc0d04fe35daa48`. The checked Russian dictionaries are from [pf2r](https://gitlab.com/gnuraco/pf2r/-/tree/dcd0f0ed323e5254f48d0e226d6f3dd3a675ff3a). Babele remains 2.9.1 with the existing local patches.

The older `run.sh compile` uses a different compiler that omits slug generation. Its deploy step also omits runtime files. Use the precompiled official packs for this update. Keep the unpacked release disposable since opening LevelDB can change files. Use a fresh output directory for each run. Run from the repository root with FOUNDRY_APP and FOUNDRY_DATA set on the build host.

```sh
mkdir -p work
( set -e
  mkdir -p target/feybound
  cd target/feybound
  curl -fLsS https://github.com/foundryvtt/pf2e/releases/download/pf2e-8.7.2/system.zip -o system.zip
  echo "488468285ac1b0bb637920399232e372d422f3aa793e7d119fc0d04fe35daa48  system.zip" | sha256sum -c -
  run=$(mktemp -d "$PWD/run.XXXXXXXX")
  unzip -q system.zip -d "$run/release"
  cd ../..
  node scripts/stage-release.mjs "$run/release" "$run/overlay"
  tar -cf work/pf2e-8.7.2-v13.tar -C "$run/overlay" systems modules
  sha256sum work/pf2e-8.7.2-v13.tar
)
```

The staging script checks the pack layout, rule keys, ItemAlteration properties, item slugs and both directions of embedded links. It preserves 70 previously available top-level documents and their children. The result has 100 packs, 30,483 documents and 102,987 embedded records. The three new bestiaries are Feybound, Vaultlines and The Dead God's Hand.

## Compatibility decisions

- Keep the installed world schema and mark pack data for v13 and PF2e schema 0.956. The compatibility work targets PF2e content. It does not implement all v14 features or SF2e migrations.
- Restore the v13 aura default. The callback receives the individual effect. The earlier `4fcd3122c` backport expected the parent, excluding the source from Victor's Wreath. Explicit values take precedence. Existing actors with explicit overrides need individual review.
- Port spell area overrides, critical-hit weakness application, injected IWR exceptions, duplicate checks for complex AE-like array values and Trick Magic Item proficiency. Retain the blast correction documented in [the earlier audit](backport-audit.md).
- Add the Feybound ancestry traits and true-name equipment trait. Fill missing language keys while retaining customized v13 strings.
- Adapt the pf2e-ru converters for granted item names, journal page names and embedded items. The local name fallback uses document IDs and English names. A translated community name wins. Description replacements apply only to the exact dictionary text used during staging. Verify the source again when rebuilding against new dictionaries. The regular dictionary sync leaves the converter files intact.
- All 381 documents identified by publication or bestiary membership have Russian titles. The local supplement supplies 157 distinct names and 11 character option descriptions. Some spells, equipment, creature descriptions and embedded abilities still have English text.

## Installation and rollback

Confirm a service window. Check the staged archive hash, unpack outside Data and compare the current runtime and translation scripts to the build inputs. If those changed, restage. Stop the system service `foundry1` before swapping any database. Save complete copies of `Data/systems/pf2e` and `Data/modules/pf2e-ru/scripts/babele` outside Data. Build a sibling copy of the live system with the packs directory replaced in full and other staged files overlaid. Replace files atomically so no shared inode is modified. Swap the prepared system and converter directories while stopped. Leave worlds, Babele core and community dictionaries alone.

Start the service and check logs for pack migrations. Open the world in Russian, confirm all three packs and load the four Feybound ancestries. Test Victor's Wreath with Divine Spark selected on a visible square-grid scene. The owner and an ally at 10 feet should each have one +1 status modifier to attack rolls. An enemy should have none. Move the ally to 40 feet and back, then disable the spark. Check removal and reapplication after movement finishes.

For rollback, stop the same service, set the new system and converter directories aside and restore both saved directories. Restart and recheck the manifest and world. Restoring system files does not remove previously imported world items.

## Aura of Despair

The active effect adds a derived Workbench minimum of 1 in the v13 runtime. It does not impose frightened, override a stronger floor or block manual removal. The existing fear save penalty remains intact. PF2e Automations 1.3.11 has a separate end-turn handler which can delete the condition directly. The optional local adapter in `scripts/v13-runtime.mjs` changes the lower bound in that handler. Register its result against the original `pf2e-automations/src/index.js` in the local patch store. Keep third-party module files outside the public system archive.

Test each reducer separately. Load Workbench with its client setting enabled before entering the game, or enable the PF2e Automations world setting. With the champion's aura active, an enemy at 10 feet stays at 0 without fear, drops from 2 to 1 and stays at 1 on a second end turn. An ally drops from 1 to 0. Moving the enemy to 40 feet or suppressing the aura restores normal decay. The v13.351 browser fixture passed those checks with Workbench 6.35.7 and PF2e Automations 1.3.11. No automation setting is changed by the deployment.
