import "./style.css";
import { startArrivals } from "./arrive.js";
import { startBar } from "./bar.js";
import { startHero } from "./hero.js";
import { startLanguage } from "./language.js";
import { startLookup } from "./lookup.js";
import { startMoment } from "./moment.js";
import { startProof } from "./proof.js";
import { startReplay } from "./replay.js";
import { startScan } from "./scan.js";
import { startStatus } from "./status.js";
import { startTabs } from "./tabs.js";
import { startVault } from "./vault.js";

// The other parts write their texts in the language that this finds.
startLanguage();
startTabs();
startBar();
startHero();
startReplay();
startMoment();
startProof();
startScan();
startLookup();
startVault();
startStatus();
startArrivals();
