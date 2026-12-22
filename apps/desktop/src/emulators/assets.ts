import type { EmulatorId } from "@playcounter/shared";
import azaharIconUrl from "../../../../assets/emulators/azahar/azahar.png";
import bluestacksIconUrl from "../../../../assets/emulators/bluestacks/bluestacks.png";
import cemuIconUrl from "../../../../assets/emulators/cemu/cemu.png";
import dolphinIconUrl from "../../../../assets/emulators/dolphin/dolphin-emu.svg";
import dosboxIconUrl from "../../../../assets/emulators/dosbox/DOSBox_icon.png";
import duckstationIconUrl from "../../../../assets/emulators/duckstation/duckstation.png";
import edenIconUrl from "../../../../assets/emulators/eden/eden.png";
import flycastIconUrl from "../../../../assets/emulators/flycast/flycast.png";
import melondsIconUrl from "../../../../assets/emulators/melonds/melonds.png";
import mesenIconUrl from "../../../../assets/emulators/mesen/mesen.png";
import mgbaIconUrl from "../../../../assets/emulators/mgba/mgba.png";
import pcsx2IconUrl from "../../../../assets/emulators/pcsx2/pcsx2.png";
import ppssppIconUrl from "../../../../assets/emulators/ppsspp/ppsspp.png";
import project64IconUrl from "../../../../assets/emulators/project64/project64.png";
import retroarchIconUrl from "../../../../assets/emulators/retroarch/retroarch.svg";
import rpcs3IconUrl from "../../../../assets/emulators/rpcs3/rpcs3.svg";
import ryujinxIconUrl from "../../../../assets/emulators/ryujinx/ryujinx.png";
import shadps4IconUrl from "../../../../assets/emulators/shadps4/shadps4.svg";
import snes9xIconUrl from "../../../../assets/emulators/snes9x/snes9x.png";
import suyuIconUrl from "../../../../assets/emulators/suyu/suyu.svg";
import vita3kIconUrl from "../../../../assets/emulators/vita3k/vita3k.svg";
import xemuIconUrl from "../../../../assets/emulators/xemu/xemu.svg";
import xeniaIconUrl from "../../../../assets/emulators/xenia/xenia.png";
import yuzuIconUrl from "../../../../assets/emulators/yuzu/yuzu.svg";

export const emulatorAssetUrls: Readonly<Record<string, string>> = {
  dosbox: dosboxIconUrl,
  dolphin: dolphinIconUrl,
  pcsx2: pcsx2IconUrl,
  mgba: mgbaIconUrl,
  cemu: cemuIconUrl,
  rpcs3: rpcs3IconUrl,
  ppsspp: ppssppIconUrl,
  duckstation: duckstationIconUrl,
  ryujinx: ryujinxIconUrl,
  eden: edenIconUrl,
  yuzu: yuzuIconUrl,
  suyu: suyuIconUrl,
  azahar: azaharIconUrl,
  melonds: melondsIconUrl,
  xenia: xeniaIconUrl,
  shadps4: shadps4IconUrl,
  bluestacks: bluestacksIconUrl,
  project64: project64IconUrl,
  snes9x: snes9xIconUrl,
  mesen: mesenIconUrl,
  vita3k: vita3kIconUrl,
  xemu: xemuIconUrl,
  flycast: flycastIconUrl,
  retroarch: retroarchIconUrl,
} satisfies Record<EmulatorId, string>;
