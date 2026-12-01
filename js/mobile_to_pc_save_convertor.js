"use strict";

// Converts a mobile (Android / iOS) Antimatter Dimensions save to a PC (web / Steam) save.
// This is a port of ExportToWebNew from the mobile apps. The apps export from the loaded game,
// this page works from the save's JSON alone, so the few values the apps compute from game state
// (autobuyer unlocks, Replicanti upgrade costs, total Time Theorems) are recomputed below.

const MobileToPcSave = (() => {
    const ANDROID_START = "AntimatterDimensionsAndroidSaveFormat";
    const APPLE_START = "AntimatterDimensionsAppleSaveFormat";
    const ANDROID_OLD_START = "H4sIAAA";
    const PC_START = "AntimatterDimensionsSavefileFormat";
    const SAVE_END = "EndOfSavefile";
    const MOBILE_VERSION = "AAA";
    const PC_VERSION = "AAB";

    const DOUBLE_MAX = Number.MAX_VALUE;
    const DEFAULT_MAX_TIME = 60000 * 60 * 24 * 31;
    const BEST_TIME_DEFAULT = 999999999999;

    // ---------------------------------------------------------------------------------------
    // Game tables
    // ---------------------------------------------------------------------------------------

    // Index = bit in player.infinityUpgradeBits / player.celestials.ra.chargedBits
    const INFINITY_UPGRADE_NAMES = [
        "timeMult", "18Mult", "36Mult", "resetBoost", "dimMult", "27Mult", "45Mult", "galaxyBoost", "timeMult2",
        "unspentBonus", "resetMult", "passiveGen", "skipReset1", "skipReset2", "skipReset3", "skipResetGalaxy",
        "ipOffline",
    ];

    // Index = bit in player.breakInfinityUpgradeBits
    const BREAK_INFINITY_UPGRADE_NAMES = [
        "totalMult", "currentMult", "infinitiedMult", "achievementMult", "challengeMult", "infinitiedGeneration",
        "autobuyMaxDimboosts", "postGalaxy", "autoBuyerUpgrade",
    ];

    // [name, mobile bit, web bit]
    const GLYPH_EFFECTS = [
        ["timepow", 0, 0], ["timespeed", 1, 1], ["timeetermult", 2, 2], ["timeEP", 3, 3],
        ["dilationDT", 4, 4], ["dilationgalaxyThreshold", 5, 5], ["dilationTTgen", 6, 6], ["dilationpow", 7, 7],
        ["replicationspeed", 8, 8], ["replicationpow", 9, 9], ["replicationdtgain", 10, 10],
        ["replicationglyphlevel", 11, 11],
        ["infinitypow", 12, 12], ["infinityrate", 13, 13], ["infinityIP", 14, 14], ["infinityinfmult", 15, 15],
        ["powerpow", 16, 16], ["powermult", 17, 17], ["powerdimboost", 18, 18], ["powerbuy10", 19, 19],
        ["effarigblackhole", 20, 22], ["effarigrm", 21, 20], ["effarigglyph", 22, 21],
        ["effarigachievement", 23, 23], ["effarigforgotten", 24, 24], ["effarigdimensions", 25, 25],
        ["effarigantimatter", 26, 26], ["timeshardpow", 27, 27],
        ["cursedgalaxies", 28, 0], ["curseddimensions", 29, 1], ["cursedtickspeed", 30, 2], ["cursedEP", 31, 3],
        ["realityglyphlevel", 32, 4], ["realitygalaxies", 33, 5], ["realityrow1pow", 34, 6],
        ["realityDTglyph", 35, 7],
        ["companiondescription", 36, 8], ["companionEP", 37, 9],
    ];

    const NORMAL_STUDY_COSTS = {
        11: 1, 21: 3, 22: 2, 31: 3, 32: 2, 33: 2, 41: 4, 42: 6, 51: 3, 61: 3, 62: 3, 71: 4, 72: 6, 73: 5, 81: 4,
        82: 6, 83: 5, 91: 4, 92: 5, 93: 7, 101: 4, 102: 6, 103: 6, 111: 12, 121: 9, 122: 9, 123: 9, 131: 5,
        132: 5, 133: 5, 141: 4, 142: 4, 143: 4, 151: 8, 161: 7, 162: 7, 171: 15, 181: 200, 191: 400, 192: 730,
        193: 300, 201: 900, 211: 120, 212: 150, 213: 200, 214: 120, 221: 900, 222: 900, 223: 900, 224: 900,
        225: 900, 226: 900, 227: 900, 228: 900, 231: 500, 232: 500, 233: 500, 234: 500,
        301: 0, 302: 0, 303: 0, 304: 0,
    };
    // Index = EC id - 1
    const EC_STUDY_COSTS = [30, 35, 40, 70, 130, 85, 115, 115, 415, 550, 1, 1];
    // Index = dilation study id - 1
    const DILATION_STUDY_COSTS = [5000, 1e6, 1e7, 1e8, 1e9, 1];

    const PELLE_REBUYABLE_NAMES = [
        "antimatterDimensionMult", "timeSpeedMult", "glyphLevels", "infConversion", "galaxyPower",
        "galaxyGeneratorAdditive", "galaxyGeneratorMultiplicative", "galaxyGeneratorAntimatterMult",
        "galaxyGeneratorIPMult", "galaxyGeneratorEPMult",
    ];
    const PELLE_RIFT_NAMES = ["vacuum", "decay", "chaos", "recursion", "paradox"];
    const PELLE_UPGRADE_AD_AUTOBUYERS_1 = 0;
    const PELLE_UPGRADE_AD_AUTOBUYERS_2 = 3;
    const PELLE_UPGRADE_TICKSPEED_AUTOBUYER = 5;

    // The web stores the pet with Remembrance by its (English) name
    const RA_PET_NAMES = ["Teresa", "Effarig", "The Nameless Ones", "V"];

    // Mobile notation name -> web notation name, where they differ
    const NOTATION_WEB_NAMES = { "Blob": "Blobs", "Emoji": "Emojis" };
    const NOTATIONS_NOT_ON_WEB = ["Custom", "Flag", "Greek", "Mixed logarithm", "Omega", "Random", "YesNo"];

    const MAX_SACRIFICE_FOR_EFFECTS = 1e100;

    // Keys that only saves from old versions of the mobile app have. The app migrates them on load,
    // this page does not.
    const LEGACY_KEYS = [
        "pows", "money", "totalmoney", "resets", "challenges", "currentChallenge", "challengeTimes", "infinitied",
        "infinitiedBank", "lastTenRuns", "lastTenEternities", "infMult", "epmult", "dimensionAutobuyers",
        "tickspeedAutobuyer", "dimboostAutobuyer", "galaxyAutobuyer", "infinityAutobuyer", "sacrificeAutobuyer",
        "eternityAutobuyer", "infinityDimensions", "timeDimensions", "newsSeen", "thisInfinityTime",
    ];

    // ---------------------------------------------------------------------------------------
    // Default player (mirrors the Player class of the apps); fills in whatever a save lacks
    // ---------------------------------------------------------------------------------------

    function D(mantissa, exponent) {
        return { mantissa, exponent };
    }

    function times(count, create) {
        return Array.from({ length: count }, (_, i) => create(i));
    }

    function defaultPastRun(extra) {
        return Object.assign({
            time: DOUBLE_MAX,
            realTime: DOUBLE_MAX,
            currencyGain: D(1, 0),
            prestigeCountGain: D(1, 0),
            challenge: "",
        }, extra);
    }

    function defaultSpeedrunRun() {
        return {
            isSegmented: false,
            usedSTD: false,
            startDate: 0,
            name: "",
            offlineTimeUsed: 0,
            records: times(26, () => 0),
            achievementTimes: {},
            seedSelection: 1,
            initialSeed: 0,
        };
    }

    function defaultRaPet() {
        return { level: 1, memories: 0, memoryChunks: 0, memoryUpgrades: 0, chunkUpgrades: 0 };
    }

    function defaultPelleRift() {
        return { fill: D(0, 0), active: false, reducedTo: 1, percentageSpent: 0 };
    }

    function defaultPlayer() {
        const now = Date.now();
        const initialSeed = Math.floor(now * Math.random() + 1);
        const intervaledAutobuyer = () => ({ isActive: true, lastTick: 0 });
        const simpleAutobuyer = () => ({ isActive: true });
        const idBaseCosts = [8, 9, 10, 20, 140, 200, 250, 280];
        const tdBaseCosts = [D(1, 0), D(5, 0), D(1, 2), D(1, 3), D(1, 2350), D(1, 2650), D(1, 3000), D(1, 3350)];
        return {
            antimatter: D(1, 1),
            dimensions: {
                antimatter: times(8, () => ({ amount: D(0, 0), bought: 0, costBumps: 0 })),
                infinity: times(8, i => ({
                    amount: D(0, 0), bought: 0, baseAmount: 0, cost: D(1, idBaseCosts[i]), isUnlocked: false,
                })),
                time: times(8, i => ({ amount: D(0, 0), bought: 0, cost: tdBaseCosts[i] })),
            },
            challenge: {
                normal: {
                    current: 0,
                    bestTimes: times(11, () => DEFAULT_MAX_TIME),
                    completedBits: 0,
                    c2Pow: D(1, 0),
                    c3Pow: D(1, -2),
                    c8TotalSacrifice: D(1, 0),
                    c9TickspeedCostBumps: 0,
                },
                infinity: {
                    current: 0,
                    unlocked: 0,
                    bestTimes: times(8, () => DEFAULT_MAX_TIME),
                    completedBits: 0,
                    ic4Tier: -1,
                    ic2Count: 0,
                },
                eternity: {
                    current: 0,
                    unlocked: 0,
                    completions: times(12, () => 0),
                    requirementBits: 0,
                    ec8InfinityDimensionPurchasesLeft: 50,
                    ec8ReplicantiPurchasesLeft: 40,
                },
            },
            totalTickGained: 0,
            totalTickBought: 0,
            buyUntil10: true,
            sacrificed: D(0, 0),
            brake: false,
            dimensionBoosts: 0,
            infinities: D(0, 0),
            bankedInfinities: D(0, 0),
            eternities: D(0, 0),
            replicanti: {
                amount: D(0, 0),
                unl: false,
                chanceUpgrades: 0,
                intervalUpgrades: 0,
                maxGalaxiesUpgrades: 0,
                galaxies: 0,
                galaxybuyer: false,
                timer: 0,
            },
            galaxies: 0,
            dilation: {
                studies: [],
                active: false,
                tachyonParticles: D(0, 0),
                dilatedTime: D(0, 0),
                nextThreshold: D(1, 3),
                freeGalaxies: 0,
                baseFreeGalaxies: 0,
                upgradeBits: 0,
                rebuyables: times(6, () => 0),
                lastEP: D(-1, 0),
            },
            timestudy: {
                theorem: D(0, 0),
                amBought: 0,
                ipBought: 0,
                epBought: 0,
                studies: [],
                shopMinimized: false,
                preferredPaths: { dimension: [], pace: -1 },
                presets: times(6, () => ({ name: "", studies: "" })),
                alwaysBuyAll: false,
            },
            infinityPower: D(1, 0),
            matter: D(0, 0),
            lastUpdate: now,
            achievements: times(18, () => 0),
            secretAchievements: times(4, () => 0),
            options: {
                news: { enabled: true, repeatBuffer: 40, AIChance: 0, speed: 1, includeAnimated: true },
                notation: "Mixed scientific",
                notationDigits: { comma: 5, notation: 9 },
                retryChallenge: false,
                retryCelestial: false,
                showAllChallenges: false,
                cloudEnabled: false,
                hideGoogleName: false,
                showCloudModal: true,
                forceCloudOverwrite: false,
                syncSaveIntervals: true,
                autobuyersOn: true,
                hotkeys: true,
                themeClassic: "Normal",
                themeModern: "Normal",
                updateRate: 50,
                newUI: true,
                offlineProgress: "SHOWN",
                loadBackupWithoutOffline: false,
                automaticTabSwitching: true,
                respecIntoProtected: false,
                offlineTicks: 1000,
                hibernationCatchup: true,
                statTabResources: 0,
                multiplierTab: { currTab: 0, showAltGroup: false, replacePowers: false },
                autosaveInterval: 30000,
                showTimeSinceSave: true,
                saveFileName: "",
                exportedFileCount: 0,
                hideCompletedAchievementRows: false,
                glyphTextColors: true,
                headerTextColored: true,
                showNewGlyphIcon: true,
                showUnequippedGlyphIcon: true,
                highContrastRarity: false,
                swapGlyphColors: false,
                hideAlterationEffects: false,
                ignoreGlyphEffects: true,
                ignoreGlyphLevel: true,
                ignoreGlyphRarity: true,
                glyphBG: 0,
                glyphBorders: true,
                showHintText: {
                    showPercentage: true,
                    achievements: true,
                    achievementUnlockStates: true,
                    challenges: true,
                    studies: true,
                    glyphEffectDots: true,
                    realityUpgrades: true,
                    perks: true,
                    alchemy: true,
                    glyphInfoType: 0,
                    showGlyphInfoByDefault: false,
                },
                animations: {
                    bigCrunch: true,
                    eternity: true,
                    dilation: true,
                    tachyonParticles: true,
                    reality: true,
                    background: true,
                    blobSnowflakes: 16,
                    blobHole: false,
                },
                confirmations: {
                    armageddon: true,
                    sacrifice: true,
                    challengeStart: true,
                    challengeExit: true,
                    eternity: true,
                    dilation: true,
                    realityReset: true,
                    glyphReplace: true,
                    glyphSacrifice: true,
                    glyphPurge: true,
                    harshAutoClean: true,
                    sacrificeAll: true,
                    glyphSelection: true,
                    glyphUndo: true,
                    deleteGlyphSetSave: true,
                    glyphRefine: true,
                    bigCrunch: true,
                    replicantiGalaxy: true,
                    antimatterGalaxy: true,
                    dimensionBoost: true,
                    switchAutomatorMode: true,
                    respecIAP: true,
                },
                awayProgress: {
                    antimatter: true,
                    dimensionBoosts: true,
                    antimatterGalaxies: true,
                    infinities: true,
                    infinityPoints: true,
                    replicanti: true,
                    replicantiGalaxies: true,
                    eternities: true,
                    eternityPoints: true,
                    tachyonParticles: true,
                    dilatedTime: true,
                    tachyonGalaxies: true,
                    timeTheorems: true,
                    achievementCount: true,
                    realities: true,
                    realityMachines: true,
                    imaginaryMachines: true,
                    relicShards: true,
                    darkMatter: true,
                    darkEnergy: true,
                    singularities: true,
                    celestialMemories: true,
                    blackHole: true,
                    realityShards: true,
                },
                hiddenTabBits: 0,
                hiddenSubtabBits: times(11, () => 0),
                lastOpenTab: 0,
                lastOpenSubtab: times(11, () => 0),
                perkLayout: 0,
                perkPhysicsEnabled: true,
                automatorEvents: {
                    newestFirst: false,
                    timestampType: 0,
                    maxEntries: 200,
                    clearOnReality: true,
                    clearOnRestart: true,
                },
                invertTTgenDisplay: false,
                autoRealityForFilter: false,
            },
            ipMultUpgrades: 0,
            infinityPoints: D(0, 0),
            partInfinityPoint: 0,
            partInfinitied: 0,
            breakInfinityRebuyables: [0, 0, 0],
            infinityUpgradeBits: 0,
            breakInfinityUpgradeBits: 0,
            eternityUpgradeBits: 0,
            auto: {
                dimensions: [500, 600, 700, 800, 900, 1000, 1100, 1200].map(interval => ({
                    isActive: true, lastTick: 0, interval, cost: 1, isUnlocked: false, mode: 10, bulk: 1,
                })),
                tickspeed: { isActive: true, lastTick: 0, interval: 500, cost: 1, isUnlocked: false, mode: 1 },
                dimBoost: {
                    isActive: true,
                    lastTick: 0,
                    interval: 4000,
                    cost: 1,
                    limitDimBoosts: false,
                    maxDimBoosts: 4,
                    limitUntilGalaxies: false,
                    galaxies: 10,
                    buyMaxInterval: 0,
                },
                galaxy: {
                    isActive: true,
                    lastTick: 0,
                    interval: 20000,
                    cost: 1,
                    limitGalaxies: false,
                    maxGalaxies: 1000,
                    buyMaxInterval: 0,
                },
                bigCrunch: {
                    isActive: true,
                    lastTick: 0,
                    interval: 150000,
                    cost: 1,
                    mode: 0,
                    amount: D(1, 0),
                    time: 1,
                    xHighest: D(1, 0),
                    increaseWithMult: true,
                },
                sacrifice: { isActive: true, multiplier: D(2, 0) },
                eternity: {
                    isActive: false, mode: 0, amount: D(1, 0), time: 1, xHighest: D(1, 0), increaseWithMult: true,
                },
                reality: { isActive: false, mode: 0, rm: D(1, 0), glyph: 0, time: 1, shard: 0 },
                infinityDims: times(8, intervaledAutobuyer),
                timeDims: times(8, intervaledAutobuyer),
                replicantiUpgrades: times(3, intervaledAutobuyer),
                dilationUpgrades: times(3, intervaledAutobuyer),
                timeTheorems: simpleAutobuyer(),
                ipMult: true,
                epMult: true,
                achievements: true,
                achTimer: 0,
                ec: true,
                ecTimer: 0,
                glyphSort: 0,
                glyphCollapse: false,
                glyphAutoClean: false,
                blackHolePower: times(2, simpleAutobuyer),
                realityUpgrades: times(5, simpleAutobuyer),
                imaginaryUpgrades: times(10, simpleAutobuyer),
                disableContinuum: false,
                darkMatterDims: intervaledAutobuyer(),
                ascension: intervaledAutobuyer(),
                singularity: simpleAutobuyer(),
                annihilation: { isActive: false, multiplier: 5 },
            },
            eternityPoints: D(0, 0),
            timeShards: D(0, 0),
            epMultUpgrades: 0,
            respec: false,
            news: { totalSeen: 0, paperclips: 0, uselessNewsClicks: 0, newsQueuePosition: 10, eiffelTowerChapter: 0 },
            secretUnlocks: { themes: [], viewSecretTS: false, cancerAchievements: false },
            shownRuns: { reality: true, eternity: true, infinity: true },
            requirementChecks: {
                infinity: { maxAll: false, noSacrifice: true, noAD8: true },
                eternity: { onlyAD1: true, onlyAD8: true, noAD1: true, noRG: true },
                reality: {
                    noAM: true,
                    noTriads: true,
                    noPurchasedTT: true,
                    noInfinities: true,
                    noEternities: true,
                    noContinuum: true,
                    maxID1: D(0, 0),
                    maxStudies: 0,
                    maxGlyphs: 0,
                    slowestBH: 1,
                },
                permanent: { emojiGalaxies: 0, singleTickspeed: 0, perkTreeDragging: 0 },
            },
            records: {
                gameCreatedTime: now,
                totalTimePlayed: 0,
                timePlayedAtBHUnlock: DOUBLE_MAX,
                realTimePlayed: 0,
                realTimeDoomed: 0,
                fullGameCompletions: 0,
                previousRunRealTime: 0,
                totalAntimatter: D(0, 0),
                pastTenInfinities: times(10, () => defaultPastRun()),
                pastTenEternities: times(10, () => defaultPastRun({ gainedTP: D(0, 0) })),
                pastTenRealities: times(10, () => defaultPastRun({ glyphLevel: 0, shards: 0 })),
                thisInfinity: {
                    time: 0,
                    realTime: 0,
                    lastBuyTime: 0,
                    maxAM: D(1, 1),
                    bestIPmin: D(0, 0),
                    bestIPminVal: D(0, 0),
                },
                thisEternity: {
                    time: 0,
                    realTime: 0,
                    maxAM: D(1, 1),
                    maxIP: D(0, 0),
                    bestIPmin: D(0, 0),
                    bestIPminWithoutMaxAll: D(0, 0),
                    bestInfinityTime: BEST_TIME_DEFAULT,
                    bestInfinityRealTime: BEST_TIME_DEFAULT,
                    bestInfinitiesPerMs: D(0, 0),
                    bestEPmin: D(0, 0),
                    bestEPminVal: D(0, 0),
                },
                thisReality: {
                    time: 0,
                    realTime: 0,
                    maxAM: D(1, 1),
                    maxIP: D(0, 0),
                    maxEP: D(0, 0),
                    maxReplicanti: D(0, 0),
                    maxDT: D(0, 0),
                    bestRSmin: 0,
                    bestRSminVal: 0,
                    bestEPmin: D(0, 0),
                    bestEternityTime: BEST_TIME_DEFAULT,
                    bestEternitiesPerMs: D(0, 0),
                },
                bestReality: {
                    time: BEST_TIME_DEFAULT,
                    realTime: BEST_TIME_DEFAULT,
                    speedSet: [],
                    glyphRarity: 0,
                    bestRM: D(0, 0),
                    bestRMSet: [],
                    bestRMmin: D(0, 0),
                    bestRMminSet: [],
                    glyphLevel: 0,
                    glyphLevelSet: [],
                    bestEP: D(0, 0),
                    bestEPSet: [],
                    iMCapSet: [],
                    laitelaSet: [],
                },
            },
            speedrun: Object.assign(defaultSpeedrunRun(), {
                isUnlocked: false,
                isActive: false,
                hasStarted: false,
                hideInfo: false,
                displayAllMilestones: false,
                previousRuns: [],
            }),
            realities: D(0, 0),
            reality: {
                realityMachines: D(0, 0),
                maxRM: D(0, 0),
                imaginaryMachines: 0,
                iMCap: 0,
                glyphs: {
                    active: [],
                    inventory: [],
                    sac: { power: 0, infinity: 0, time: 0, replication: 0, dilation: 0, effarig: 0, reality: 0 },
                    undo: [],
                    sets: times(7, () => ({ name: "", glyphs: [] })),
                    protectedRows: 2,
                    filter: { select: 0, trash: 0, basicRarity: 0, basicEffectCount: 0, types: {} },
                    createdRealityGlyph: false,
                    cosmetics: {
                        active: false, glowNotification: false, unlockedFromNG: [], symbolMap: {}, colorMap: {},
                    },
                },
                initialSeed,
                seed: initialSeed | 0,
                secondGaussian: 1e6,
                musicSeed: Math.floor(now * Math.random() + 0xBCDDECCB),
                musicSecondGaussian: 1e6,
                rebuyables: times(5, () => 0),
                upgradeBits: 0,
                upgradeRequirementBits: 0,
                imaginaryRebuyables: times(10, () => 0),
                imaginaryUpgradeBits: 0,
                imaginaryRequirementBits: 0,
                reqLock: { reality: 0, imaginary: 0 },
                perks: [],
                perkPoints: D(0, 0),
                respec: false,
                showGlyphSacrifice: false,
                showSidebarPanel: 0,
                applyFilterToPurge: false,
                moveGlyphsOnProtection: false,
                partEternitied: D(0, 0),
                partSimulated: 0,
                gainedAutoAchievements: true,
                automator: {
                    state: {
                        mode: 0,
                        topLevelScript: 1,
                        editorScript: 1,
                        repeat: true,
                        forceRestart: true,
                        followExecution: true,
                        stack: [],
                    },
                    scripts: [],
                    constants: {},
                    constantSortOrder: [],
                    execTimer: 0,
                    type: 0,
                    forceUnlock: false,
                    currentInfoPane: 0,
                },
                hasCheckedFilter: false,
            },
            blackHole: times(2, id => ({
                id,
                intervalUpgrades: 0,
                powerUpgrades: 0,
                durationUpgrades: 0,
                phase: 0,
                active: false,
                unlocked: false,
                activations: 0,
            })),
            blackHolePause: false,
            blackHoleAutoPauseMode: 0,
            blackHolePauseTime: 0,
            blackHoleNegative: 1,
            celestials: {
                teresa: {
                    pouredAmount: 0,
                    unlockBits: 0,
                    run: false,
                    bestRunAM: D(1, 0),
                    bestAMSet: [],
                    perkShop: times(6, () => 0),
                    lastRepeatedMachines: D(0, 0),
                    quoteBits: 0,
                },
                effarig: {
                    relicShards: D(0, 0),
                    unlockBits: 0,
                    run: false,
                    autoAdjustGlyphWeights: true,
                    glyphWeights: { ep: 25, repl: 25, dt: 25, eternities: 25 },
                    quoteBits: 0,
                },
                enslaved: {
                    isStoring: false,
                    stored: 0,
                    isStoringReal: false,
                    storedReal: 0,
                    autoStoreReal: false,
                    isAutoReleasing: false,
                    unlocks: [],
                    run: false,
                    completed: false,
                    tesseracts: 0,
                    hasSecretStudy: false,
                    feltEternity: false,
                    progressBits: 0,
                    hintBits: 0,
                    hintUnlockProgress: 0,
                    glyphHintsGiven: 0,
                    zeroHintTime: 0,
                    quoteBits: 0,
                },
                v: {
                    unlockBits: 0,
                    run: false,
                    runUnlocks: times(9, () => 0),
                    goalReductionSteps: times(9, () => 0),
                    STSpent: 0,
                    runGlyphs: times(9, () => []),
                    runRecords: [-10, 0, 0, 0, 0, 0, 0, 0, 0],
                    wantsFlipped: true,
                    quoteBits: 0,
                },
                ra: {
                    momentumTime: 0,
                    unlockBits: 0,
                    run: false,
                    chargedBits: 0,
                    discharge: false,
                    peakGamespeed: 1,
                    pets: { teresa: defaultRaPet(), effarig: defaultRaPet(), enslaved: defaultRaPet(), v: defaultRaPet() },
                    petWithRemembrance: 0,
                    alchemy: times(21, () => ({ amount: 0, reaction: false })),
                    highestRefinementValue: { power: 0, infinity: 0, time: 0, replication: 0, dilation: 0, effarig: 0 },
                    quoteBits: 0,
                },
                laitela: {
                    run: false,
                    difficultyTier: 0,
                    darkMatter: D(0, 0),
                    maxDarkMatter: D(0, 0),
                    dimensions: times(4, () => ({
                        amount: D(0, 0),
                        intervalUpgrades: 0,
                        powerDMUpgrades: 0,
                        powerDEUpgrades: 0,
                        timeSinceLastUpdate: 0,
                        ascensions: 0,
                    })),
                    entropy: 0,
                    thisCompletion: 3600,
                    fastestCompletion: 3600,
                    darkMatterMult: 1,
                    darkEnergy: 0,
                    singularitySorting: { displayResource: 0, sortResource: 0, showCompleted: 0, sortOrder: 0 },
                    singularities: 0,
                    singularityCapIncreases: 0,
                    lastCheckedMilestones: 0,
                    milestoneGlow: true,
                    quoteBits: 0,
                },
                pelle: {
                    doomed: false,
                    upgrades: [],
                    remnants: 0,
                    realityShards: D(0, 0),
                    records: {
                        totalAntimatter: D(0, 0), totalInfinityPoints: D(0, 0), totalEternityPoints: D(0, 0),
                    },
                    rebuyables: times(10, () => 0),
                    rifts: {
                        vacuum: defaultPelleRift(),
                        decay: defaultPelleRift(),
                        chaos: defaultPelleRift(),
                        recursion: defaultPelleRift(),
                        paradox: defaultPelleRift(),
                    },
                    progressBits: 0,
                    galaxyGenerator: {
                        unlocked: false, spentGalaxies: 0, generatedGalaxies: 0, phase: 0, sacrificeActive: false,
                    },
                    collapsed: { upgrades: false, rifts: false, galaxies: false },
                    showBought: false,
                    quoteBits: 0,
                },
            },
            isGameEnd: false,
            creditsFinished: false,
            triggeredTabNotificationBits: 0,
            tutorialState: 0,
            tutorialActive: true,
            IAP: { enabled: false },
        };
    }

    function isPlainObject(value) {
        return value !== null && typeof value === "object" && !Array.isArray(value);
    }

    // A value shaped like a BigDouble ({ mantissa, exponent }) is a leaf and never merged into
    function isBigDouble(value) {
        return isPlainObject(value) && "mantissa" in value && "exponent" in value;
    }

    // Lays the save over the defaults: every value the save has wins, every value it lacks (or has
    // with the wrong shape) comes from the defaults. Fixed-size arrays are padded to their size.
    function withDefaults(save, defaults) {
        if (isBigDouble(defaults)) {
            return save === null || save === undefined ? defaults : save;
        }
        if (Array.isArray(defaults)) {
            if (!Array.isArray(save)) return defaults;
            if (defaults.length === 0) return save;
            const length = Math.max(save.length, defaults.length);
            return times(length, i => {
                const template = defaults[Math.min(i, defaults.length - 1)];
                return i < save.length ? withDefaults(save[i], template) : template;
            });
        }
        if (isPlainObject(defaults)) {
            if (!isPlainObject(save)) return defaults;
            const result = Object.assign({}, save);
            for (const key of Object.keys(defaults)) {
                result[key] = withDefaults(save[key], defaults[key]);
            }
            return result;
        }
        if (save === null || save === undefined) return defaults;
        return save;
    }

    // ---------------------------------------------------------------------------------------
    // BigDouble helpers (saved as { mantissa, exponent }, the web wants "1.5e+20" strings)
    // ---------------------------------------------------------------------------------------

    function normalize(mantissa, exponent) {
        if (!Number.isFinite(mantissa) || !Number.isFinite(exponent) || mantissa === 0) return { m: 0, e: 0 };
        let m = mantissa;
        let e = exponent;
        const absolute = Math.abs(m);
        if (absolute < 1 || absolute >= 10) {
            const shift = Math.floor(Math.log10(absolute));
            m /= Math.pow(10, shift);
            e += shift;
            // Guards against log10 / pow rounding at the edges
            if (Math.abs(m) >= 10) {
                m /= 10;
                e++;
            } else if (Math.abs(m) < 1) {
                m *= 10;
                e--;
            }
        }
        return { m, e };
    }

    function fromNumber(value) {
        return normalize(value, 0);
    }

    function bd(value) {
        if (value === null || value === undefined) return { m: 0, e: 0 };
        if (typeof value === "number") return fromNumber(value);
        if (typeof value === "string") {
            const parts = value.toLowerCase().split("e");
            return normalize(Number(parts[0]), parts.length > 1 ? Number(parts[1]) : 0);
        }
        if (typeof value === "object") {
            const m = Number(value.mantissa !== undefined ? value.mantissa : value.Mantissa);
            const e = Number(value.exponent !== undefined ? value.exponent : value.Exponent);
            // Saved values are already normalized; they are kept bit for bit
            if (Number.isFinite(m) && Number.isFinite(e)) return { m, e };
        }
        return { m: 0, e: 0 };
    }

    function formatExponent(exponent) {
        const rounded = Math.round(exponent);
        // BigInt prints every digit, where a plain number would switch to "1e+21"
        return Math.abs(rounded) >= 1e21 ? BigInt(rounded).toString() : String(rounded);
    }

    // BigDouble.toStringPlusMinus()
    function dec(value) {
        const { m, e } = bd(value);
        return `${m}e${e > 0 ? "+" : ""}${formatExponent(e)}`;
    }

    // BigDouble.toString()
    function decPlain(value) {
        const { m, e } = bd(value);
        return `${m}e${formatExponent(e)}`;
    }

    // BigDouble.toDouble(), kept finite so the result stays valid JSON
    function toNumber(value) {
        const { m, e } = bd(value);
        if (m === 0) return 0;
        if (e > 308) return m > 0 ? DOUBLE_MAX : -DOUBLE_MAX;
        if (e < -324) return 0;
        const result = Number(`${m}e${formatExponent(e)}`);
        if (!Number.isFinite(result)) return m > 0 ? DOUBLE_MAX : -DOUBLE_MAX;
        return result;
    }

    function decDivide(value, divisor) {
        const a = bd(value);
        const b = fromNumber(divisor);
        if (b.m === 0) return dec(value);
        const { m, e } = normalize(a.m / b.m, a.e - b.e);
        return dec({ mantissa: m, exponent: e });
    }

    function decAdd(value, addend) {
        const a = bd(value);
        // The addend is far below the precision of a value this large
        if (a.e > 300) return dec(value);
        const { m, e } = fromNumber(toNumber(value) + addend);
        return dec({ mantissa: m, exponent: e });
    }

    // The larger of two values that are never negative
    function decMax(first, second) {
        const a = bd(first);
        const b = bd(second);
        if (a.m <= 0) return dec(second);
        if (b.m <= 0) return dec(first);
        const firstIsLarger = a.e !== b.e ? a.e > b.e : a.m >= b.m;
        return dec(firstIsLarger ? first : second);
    }

    function decPow10(log) {
        const exponent = Math.floor(log);
        const { m, e } = normalize(Math.pow(10, log - exponent), exponent);
        return dec({ mantissa: m, exponent: e });
    }

    // ---------------------------------------------------------------------------------------
    // Bit helpers (bit sets are saved as one number and can be wider than 32 bits)
    // ---------------------------------------------------------------------------------------

    function num(value, fallback = 0) {
        const number = Number(value);
        return Number.isFinite(number) ? number : fallback;
    }

    function hasBit(bits, index) {
        return Math.floor(num(bits) / Math.pow(2, index)) % 2 === 1;
    }

    function bitsToList(bits, startIndex) {
        const list = [];
        for (let i = 0; i < 53; i++) {
            if (hasBit(bits, i)) list.push(i + startIndex);
        }
        return list;
    }

    function shiftLeft(bits, count) {
        return num(bits) * Math.pow(2, count);
    }

    // ---------------------------------------------------------------------------------------
    // Glyphs
    // ---------------------------------------------------------------------------------------

    function glyphTypeId(type) {
        if (typeof type === "string") return type;
        if (isPlainObject(type) && typeof type.id === "string") return type.id;
        return "none";
    }

    // The apps number a few glyph effects differently from the web
    function webEffectBitmask(effects) {
        if (typeof effects === "number") {
            let bitmask = 0;
            for (const [, mobileBit, webBit] of GLYPH_EFFECTS) {
                if (hasBit(effects, mobileBit)) bitmask += Math.pow(2, webBit);
            }
            return bitmask;
        }
        if (Array.isArray(effects)) {
            const names = effects.map(effect => (isPlainObject(effect) ? effect.name : effect));
            let bitmask = 0;
            for (const [name, , webBit] of GLYPH_EFFECTS) {
                if (names.includes(name)) bitmask += Math.pow(2, webBit);
            }
            return bitmask;
        }
        return 0;
    }

    function rarityToStrength(rarity) {
        return num(rarity) / 40 + 1;
    }

    function convertGlyphs(glyphs, glyphSet = false) {
        if (!Array.isArray(glyphs)) return [];
        return glyphs.filter(isPlainObject).map(glyph => {
            const out = {};
            const level = num(glyph.level);
            if (!glyphSet) {
                out.id = glyph.id === undefined ? null : glyph.id;
                out.idx = num(glyph.idx, -1);
            }
            out.type = glyphTypeId(glyph.type);
            out.level = level;
            // rawLevel is not stored by the apps
            if (!glyphSet) out.rawLevel = level;
            out.strength = rarityToStrength(glyph.rarity);
            if (glyph.cosmetic !== null && glyph.cosmetic !== undefined) out.cosmetic = glyphTypeId(glyph.cosmetic);
            if (glyph.fixedCosmetic !== null && glyph.fixedCosmetic !== undefined) {
                out.fixedCosmetic = glyphTypeId(glyph.fixedCosmetic);
            }
            if (glyph.symbol !== null && glyph.symbol !== undefined) out.symbol = glyph.symbol;
            if (glyph.color !== null && glyph.color !== undefined) out.color = glyph.color;
            out.effects = webEffectBitmask(glyph.effects);
            return out;
        });
    }

    // ---------------------------------------------------------------------------------------
    // Values the apps compute from game state
    // ---------------------------------------------------------------------------------------

    function isAchievementUnlocked(p, id) {
        const row = Math.floor(id / 10);
        const column = id % 10;
        return hasBit(p.achievements[row - 1], column - 1);
    }

    // Two achievements carry each other's id on the web: "Zero Deaths" is 77 in the apps and 64
    // on the web, "1 million is a lot" is 64 in the apps and 77 on the web (the web renumbered
    // 43/64/77 in a three-way swap, the apps only swapped 43 and 77). The apps' export does the
    // same through Achievements.webId / withWebNumbering.
    function webAchievementId(id) {
        if (id === 64) return 77;
        if (id === 77) return 64;
        return id;
    }

    // The achievement rows with the bits of 64 (row 6, column 4) and 77 (row 7, column 7) exchanged
    function webAchievementBits(rows) {
        const has64 = hasBit(rows[5], 3);
        const has77 = hasBit(rows[6], 6);
        if (rows.length < 7 || has64 === has77) return rows;
        const result = rows.slice();
        result[5] = num(rows[5]) + (has77 ? 1 : -1) * Math.pow(2, 3);
        result[6] = num(rows[6]) + (has64 ? 1 : -1) * Math.pow(2, 6);
        return result;
    }

    // Speedrun achievement times are keyed by the achievement's id
    function webAchievementTimes(achievementTimes) {
        if (!isPlainObject(achievementTimes)) return {};
        const result = {};
        for (const key of Object.keys(achievementTimes)) {
            result[webAchievementId(Number(key)) || key] = achievementTimes[key];
        }
        return result;
    }

    function isNormalChallengeCompleted(p, id) {
        return hasBit(p.challenge.normal.completedBits, id);
    }

    function hasPelleUpgrade(p, id) {
        return p.celestials.pelle.upgrades.includes(id);
    }

    // Pelle.isDisabled() for a mechanic that the given Pelle upgrade gives back
    function isDisabledInPelle(p, pelleUpgradeId) {
        return p.celestials.pelle.doomed && !hasPelleUpgrade(p, pelleUpgradeId);
    }

    function isDimensionAutobuyerUnlocked(p, index) {
        const autobuyer = p.auto.dimensions[index];
        const pelleUpgrade = index < 4 ? PELLE_UPGRADE_AD_AUTOBUYERS_1 : PELLE_UPGRADE_AD_AUTOBUYERS_2;
        return (autobuyer.isUnlocked || isNormalChallengeCompleted(p, index + 1)) &&
            !isDisabledInPelle(p, pelleUpgrade);
    }

    function dimensionAutobuyerBulk(p, autobuyer) {
        // Achievement 61 gives unlimited bulk; 1e100 is used to avoid issues with Infinity
        return isAchievementUnlocked(p, 61) ? 1e100 : Math.min(num(autobuyer.bulk, 1), 512);
    }

    function isTickspeedAutobuyerUnlocked(p) {
        return (p.auto.tickspeed.isUnlocked || isNormalChallengeCompleted(p, 9)) &&
            !isDisabledInPelle(p, PELLE_UPGRADE_TICKSPEED_AUTOBUYER);
    }

    function replicantiChance(p) {
        const value = Math.round(100 * 0.01 * (num(p.replicanti.chanceUpgrades) + 1)) / 100;
        return Math.min(value, 1);
    }

    function replicantiInterval(p) {
        // Time Study 22 lowers the interval cap from 50ms to 1ms
        const cap = p.timestudy.studies.includes(22) ? 1 : 50;
        return Math.max(1000 * Math.pow(0.9, num(p.replicanti.intervalUpgrades)), cap);
    }

    function replicantiGalaxySacrificeEffect(p) {
        const power = num(p.reality.glyphs.sac.replication);
        if (power <= 0 || p.celestials.pelle.doomed) return 0;
        const capped = Math.min(power, MAX_SACRIFICE_FOR_EFFECTS);
        const base = Math.log10(capped + 1) / Math.log10(MAX_SACRIFICE_FOR_EFFECTS);
        return Math.floor(1500 * Math.pow(base, 1.2));
    }

    function replicantiGalaxyCost(p) {
        const count = num(p.replicanti.maxGalaxiesUpgrades);
        const inEC6 = p.challenge.eternity.current === 6;
        const logBaseIncrease = inEC6 ? 2 : 25;
        const logCostScaling = inEC6 ? 2 : 5;
        const sacrificeEffect = replicantiGalaxySacrificeEffect(p);
        const distantRGStart = 100 + sacrificeEffect;
        const remoteRGStart = 1000 + sacrificeEffect;
        let logCost = 170 + count * logBaseIncrease + count * (count - 1) / 2 * logCostScaling;

        if (count > distantRGStart) {
            const logDistantScaling = 50;
            const extraIncrements = 5;
            const numDistant = count - distantRGStart;
            logCost += logDistantScaling * numDistant * (numDistant + 2 * extraIncrements - 1) / 2;
        }

        if (count > remoteRGStart) {
            const logRemoteScaling = 5;
            const numRemote = count - remoteRGStart;
            logCost += logRemoteScaling * numRemote * (numRemote + 1) * (2 * numRemote + 1) / 6;
        }

        return decPow10(logCost);
    }

    // The Time Theorems spent on the studies the save has (TimeStudies.calculateTimeStudiesCost)
    function timeStudiesCost(p) {
        let cost = 0;
        for (const study of p.timestudy.studies) {
            cost += NORMAL_STUDY_COSTS[study] || 0;
        }
        const unlockedEC = num(p.challenge.eternity.unlocked);
        if (unlockedEC > 0) cost += EC_STUDY_COSTS[unlockedEC - 1] || 0;
        DILATION_STUDY_COSTS.forEach((studyCost, index) => {
            if (p.dilation.studies.includes(index + 1)) cost += studyCost;
        });
        if (p.celestials.enslaved.run && p.secretUnlocks.viewSecretTS) cost -= 100;
        return cost;
    }

    function webNotation(notation) {
        if (NOTATION_WEB_NAMES[notation] !== undefined) return NOTATION_WEB_NAMES[notation];
        if (NOTATIONS_NOT_ON_WEB.includes(notation)) return "Scientific";
        return notation;
    }

    function replaceFullWidthDigits(text) {
        return text.replace(/[０-９]/g, digit => String.fromCharCode(digit.charCodeAt(0) - 0xFF10 + 0x30));
    }

    function removeLineBreaks(text) {
        return String(text).replace(/[\r\n]/g, "");
    }

    // ---------------------------------------------------------------------------------------
    // The conversion itself, in the order of ExportToWebNew
    // ---------------------------------------------------------------------------------------

    function convertDimensions(p) {
        return {
            antimatter: p.dimensions.antimatter.slice(0, 8).map(dimension => ({
                bought: dimension.bought,
                costBumps: dimension.costBumps,
                amount: dec(dimension.amount),
            })),
            infinity: p.dimensions.infinity.slice(0, 8).map(dimension => ({
                isUnlocked: dimension.isUnlocked,
                bought: dimension.bought,
                amount: dec(dimension.amount),
                cost: dec(dimension.cost),
                baseAmount: dimension.baseAmount,
            })),
            time: p.dimensions.time.slice(0, 8).map(dimension => ({
                cost: dec(dimension.cost),
                amount: dec(dimension.amount),
                bought: dimension.bought,
            })),
        };
    }

    function convertInfinityUpgrades(p) {
        const upgrades = [];
        INFINITY_UPGRADE_NAMES.forEach((name, bit) => {
            if (hasBit(p.infinityUpgradeBits, bit)) upgrades.push(name);
        });
        BREAK_INFINITY_UPGRADE_NAMES.forEach((name, bit) => {
            if (hasBit(p.breakInfinityUpgradeBits, bit)) upgrades.push(name);
        });
        return upgrades;
    }

    function convertChallenges(p) {
        const challenge = p.challenge;
        return {
            normal: {
                current: challenge.normal.current,
                bestTimes: challenge.normal.bestTimes,
                completedBits: challenge.normal.completedBits,
            },
            infinity: {
                current: challenge.infinity.current,
                bestTimes: challenge.infinity.bestTimes,
                completedBits: challenge.infinity.completedBits,
            },
            eternity: {
                current: challenge.eternity.current,
                unlocked: challenge.eternity.unlocked,
                requirementBits: challenge.eternity.requirementBits,
            },
        };
    }

    function convertAutobuyers(p) {
        const auto = p.auto;
        const tickspeedUnlocked = isTickspeedAutobuyerUnlocked(p);
        const activeAndLastTick = autobuyer => ({ isActive: autobuyer.isActive, lastTick: autobuyer.lastTick });
        const activeOnly = autobuyer => ({ isActive: autobuyer.isActive });
        return {
            autobuyersOn: p.options.autobuyersOn,
            disableContinuum: auto.disableContinuum,
            reality: {
                mode: auto.reality.mode,
                rm: dec(auto.reality.rm),
                glyph: auto.reality.glyph,
                time: auto.reality.time,
                shard: auto.reality.shard,
                isActive: auto.reality.isActive,
            },
            eternity: {
                mode: auto.eternity.mode,
                amount: dec(auto.eternity.amount),
                increaseWithMult: auto.eternity.increaseWithMult,
                time: auto.eternity.time,
                xHighest: dec(auto.eternity.xHighest),
                isActive: auto.eternity.isActive,
            },
            bigCrunch: {
                cost: auto.bigCrunch.cost,
                interval: auto.bigCrunch.interval,
                mode: auto.bigCrunch.mode,
                amount: dec(auto.bigCrunch.amount),
                increaseWithMult: auto.bigCrunch.increaseWithMult,
                time: auto.bigCrunch.time,
                xHighest: dec(auto.bigCrunch.xHighest),
                isActive: auto.bigCrunch.isActive,
                lastTick: auto.bigCrunch.lastTick,
            },
            galaxy: {
                cost: auto.galaxy.cost,
                interval: auto.galaxy.interval,
                limitGalaxies: auto.galaxy.limitGalaxies,
                maxGalaxies: auto.galaxy.maxGalaxies,
                buyMaxInterval: auto.galaxy.buyMaxInterval,
                isActive: auto.galaxy.isActive,
                lastTick: auto.galaxy.lastTick,
            },
            dimBoost: {
                cost: auto.dimBoost.cost,
                interval: auto.dimBoost.interval,
                limitDimBoosts: auto.dimBoost.limitDimBoosts,
                maxDimBoosts: auto.dimBoost.maxDimBoosts,
                limitUntilGalaxies: auto.dimBoost.limitUntilGalaxies,
                galaxies: auto.dimBoost.galaxies,
                buyMaxInterval: auto.dimBoost.buyMaxInterval,
                isActive: auto.dimBoost.isActive,
                lastTick: auto.dimBoost.lastTick,
            },
            tickspeed: {
                isUnlocked: tickspeedUnlocked,
                cost: auto.tickspeed.cost,
                interval: auto.tickspeed.interval,
                mode: auto.tickspeed.mode,
                isActive: auto.tickspeed.isActive,
                lastTick: auto.tickspeed.lastTick,
                isBought: tickspeedUnlocked,
            },
            sacrifice: {
                multiplier: dec(auto.sacrifice.multiplier),
                isActive: auto.sacrifice.isActive,
            },
            antimatterDims: {
                all: auto.dimensions.slice(0, 8).map((autobuyer, index) => {
                    const unlocked = isDimensionAutobuyerUnlocked(p, index);
                    return {
                        isUnlocked: unlocked,
                        cost: autobuyer.cost,
                        interval: autobuyer.interval,
                        bulk: dimensionAutobuyerBulk(p, autobuyer),
                        mode: autobuyer.mode,
                        isActive: autobuyer.isActive,
                        lastTick: autobuyer.lastTick,
                        isBought: unlocked,
                    };
                }),
                isActive: true,
            },
            infinityDims: { all: auto.infinityDims.map(activeAndLastTick), isActive: true },
            timeDims: { all: auto.timeDims.map(activeAndLastTick), isActive: true },
            replicantiGalaxies: { isActive: p.replicanti.galaxybuyer },
            replicantiUpgrades: { all: auto.replicantiUpgrades.map(activeAndLastTick), isActive: true },
            timeTheorems: { isActive: auto.timeTheorems.isActive },
            dilationUpgrades: { all: auto.dilationUpgrades.map(activeAndLastTick), isActive: true },
            blackHolePower: { all: auto.blackHolePower.map(activeOnly), isActive: true },
            realityUpgrades: { all: auto.realityUpgrades.map(activeOnly), isActive: true },
            imaginaryUpgrades: { all: auto.imaginaryUpgrades.map(activeOnly), isActive: true },
            darkMatterDims: activeAndLastTick(auto.darkMatterDims),
            ascension: activeAndLastTick(auto.ascension),
            annihilation: { isActive: auto.annihilation.isActive, multiplier: auto.annihilation.multiplier },
            singularity: { isActive: auto.singularity.isActive },
            ipMultBuyer: { isActive: auto.ipMult },
            epMultBuyer: { isActive: auto.epMult },
        };
    }

    function convertNews(p) {
        return {
            seen: {},
            specialTickerData: {
                uselessNewsClicks: p.news.uselessNewsClicks,
                paperclips: p.news.paperclips,
                newsQueuePosition: p.news.newsQueuePosition,
                eiffelTowerChapter: p.news.eiffelTowerChapter,
            },
            totalSeen: p.news.totalSeen,
        };
    }

    function convertRequirementChecks(p) {
        const checks = p.requirementChecks;
        return {
            infinity: {
                maxAll: checks.infinity.maxAll,
                noSacrifice: checks.infinity.noSacrifice,
                noAD8: checks.infinity.noAD8,
            },
            eternity: {
                onlyAD1: checks.eternity.onlyAD1,
                onlyAD8: checks.eternity.onlyAD8,
                noAD1: checks.eternity.noAD1,
                noRG: checks.eternity.noRG,
            },
            reality: {
                noAM: checks.reality.noAM,
                noTriads: checks.reality.noTriads,
                noPurchasedTT: checks.reality.noPurchasedTT,
                noInfinities: checks.reality.noInfinities,
                noEternities: checks.reality.noEternities,
                noContinuum: checks.reality.noContinuum,
                maxID1: dec(checks.reality.maxID1),
                maxStudies: checks.reality.maxStudies,
                maxGlyphs: checks.reality.maxGlyphs,
                slowestBH: checks.reality.slowestBH,
            },
            permanent: {
                emojiGalaxies: checks.permanent.emojiGalaxies,
                singleTickspeed: checks.permanent.singleTickspeed,
                perkTreeDragging: checks.permanent.perkTreeDragging,
            },
        };
    }

    function convertRecords(p) {
        const records = p.records;
        const best = records.bestReality;
        return {
            gameCreatedTime: records.gameCreatedTime,
            totalTimePlayed: records.totalTimePlayed,
            timePlayedAtBHUnlock: records.timePlayedAtBHUnlock,
            realTimePlayed: records.realTimePlayed,
            realTimeDoomed: records.realTimeDoomed,
            fullGameCompletions: records.fullGameCompletions,
            previousRunRealTime: records.previousRunRealTime,
            totalAntimatter: dec(records.totalAntimatter),
            recentInfinities: records.pastTenInfinities.map(run => [
                run.time,
                run.realTime,
                decPlain(run.currencyGain),
                decPlain(run.prestigeCountGain),
                String(run.challenge),
            ]),
            recentEternities: records.pastTenEternities.map(run => [
                run.time,
                run.realTime,
                decPlain(run.currencyGain),
                decPlain(run.prestigeCountGain),
                String(run.challenge),
                decPlain(run.gainedTP),
            ]),
            recentRealities: records.pastTenRealities.map(run => [
                run.time,
                run.realTime,
                decPlain(run.currencyGain),
                toNumber(run.prestigeCountGain),
                String(run.challenge),
                run.glyphLevel,
                run.shards,
            ]),
            thisInfinity: {
                time: records.thisInfinity.time,
                realTime: records.thisInfinity.realTime,
                lastBuyTime: records.thisInfinity.lastBuyTime,
                maxAM: dec(records.thisInfinity.maxAM),
                bestIPmin: dec(records.thisInfinity.bestIPmin),
                bestIPminVal: dec(records.thisInfinity.bestIPminVal),
            },
            bestInfinity: {
                time: records.thisEternity.bestInfinityTime,
                realTime: records.thisEternity.bestInfinityRealTime,
                bestIPminEternity: dec(records.thisEternity.bestIPmin),
            },
            thisEternity: {
                time: records.thisEternity.time,
                realTime: records.thisEternity.realTime,
                maxAM: dec(records.thisEternity.maxAM),
                maxIP: dec(records.thisEternity.maxIP),
                bestIPMsWithoutMaxAll: decDivide(records.thisEternity.bestIPminWithoutMaxAll, 60000),
                bestEPmin: dec(records.thisEternity.bestEPmin),
                bestEPminVal: dec(records.thisEternity.bestEPminVal),
                bestInfinitiesPerMs: dec(records.thisEternity.bestInfinitiesPerMs),
            },
            bestEternity: {
                time: records.thisReality.bestEternityTime,
                // bestEternity.realTime isn't used on web so the same value is used
                realTime: records.thisReality.bestEternityTime,
                bestEPminReality: dec(records.thisReality.bestEPmin),
            },
            thisReality: {
                time: records.thisReality.time,
                realTime: records.thisReality.realTime,
                maxAM: dec(records.thisReality.maxAM),
                maxIP: dec(records.thisReality.maxIP),
                maxEP: dec(records.thisReality.maxEP),
                bestEternitiesPerMs: dec(records.thisReality.bestEternitiesPerMs),
                maxReplicanti: dec(records.thisReality.maxReplicanti),
                maxDT: dec(records.thisReality.maxDT),
                bestRSmin: records.thisReality.bestRSmin,
                bestRSminVal: records.thisReality.bestRSminVal,
            },
            bestReality: {
                time: best.time,
                realTime: best.realTime,
                glyphStrength: rarityToStrength(best.glyphRarity),
                RM: dec(best.bestRM),
                RMSet: convertGlyphs(best.bestRMSet, true),
                RMmin: dec(best.bestRMmin),
                RMminSet: convertGlyphs(best.bestRMminSet, true),
                glyphLevel: best.glyphLevel,
                glyphLevelSet: convertGlyphs(best.glyphLevelSet, true),
                bestEP: dec(best.bestEP),
                bestEPSet: convertGlyphs(best.bestEPSet, true),
                speedSet: convertGlyphs(best.speedSet, true),
                iMCapSet: convertGlyphs(best.iMCapSet, true),
                laitelaSet: convertGlyphs(best.laitelaSet, true),
            },
        };
    }

    function convertSpeedrun(p) {
        const speedrun = p.speedrun;
        const previousRuns = {};
        const runs = Array.isArray(speedrun.previousRuns) ? speedrun.previousRuns : [];
        runs.filter(isPlainObject).forEach((savedRun, index) => {
            const run = withDefaults(savedRun, defaultSpeedrunRun());
            previousRuns[index + 1] = {
                isSegmented: run.isSegmented,
                usedSTD: run.usedSTD,
                startDate: run.startDate,
                name: run.name,
                offlineTimeUsed: run.offlineTimeUsed,
                records: run.records,
                achievementTimes: webAchievementTimes(run.achievementTimes),
                seedSelection: run.seedSelection,
                initialSeed: run.initialSeed,
            };
        });
        return {
            isUnlocked: speedrun.isUnlocked,
            isActive: speedrun.isActive,
            isSegmented: true,
            usedSTD: speedrun.usedSTD,
            hasStarted: speedrun.hasStarted,
            hideInfo: speedrun.hideInfo,
            displayAllMilestones: speedrun.displayAllMilestones,
            startDate: speedrun.startDate,
            name: speedrun.name,
            offlineTimeUsed: speedrun.offlineTimeUsed,
            records: speedrun.records,
            achievementTimes: webAchievementTimes(speedrun.achievementTimes),
            seedSelection: speedrun.seedSelection,
            initialSeed: speedrun.initialSeed,
            previousRuns,
        };
    }

    function convertReplicanti(p) {
        const replicanti = p.replicanti;
        return {
            unl: replicanti.unl,
            amount: dec(replicanti.amount),
            chance: replicantiChance(p),
            chanceCost: decPow10(150 + 15 * num(replicanti.chanceUpgrades)),
            interval: replicantiInterval(p),
            intervalCost: decPow10(140 + 10 * num(replicanti.intervalUpgrades)),
            boughtGalaxyCap: replicanti.maxGalaxiesUpgrades,
            galaxies: replicanti.galaxies,
            galCost: replicantiGalaxyCost(p),
            timer: replicanti.timer,
        };
    }

    function convertTimestudy(p) {
        const timestudy = p.timestudy;
        return {
            theorem: dec(timestudy.theorem),
            maxTheorem: decAdd(timestudy.theorem, timeStudiesCost(p)),
            amBought: timestudy.amBought,
            ipBought: timestudy.ipBought,
            epBought: timestudy.epBought,
            alwaysBuyAll: timestudy.alwaysBuyAll,
            studies: timestudy.studies,
            shopMinimized: timestudy.shopMinimized,
            preferredPaths: [
                timestudy.preferredPaths.dimension.map(path => path + 1),
                timestudy.preferredPaths.pace + 1,
            ],
            presets: timestudy.presets.map(preset => ({
                name: removeLineBreaks(preset.name),
                studies: removeLineBreaks(preset.studies),
            })),
        };
    }

    function convertEternityChalls(p) {
        const eternityChalls = {};
        for (let id = 1; id <= 12; id++) {
            const completions = num(p.challenge.eternity.completions[id - 1]);
            if (completions > 0) eternityChalls[`eterc${id}`] = completions;
        }
        return eternityChalls;
    }

    function convertDilation(p) {
        const dilation = p.dilation;
        const upgrades = [];
        for (let i = 0; i <= 8; i++) {
            if (hasBit(dilation.upgradeBits, i)) upgrades.push(i < 7 ? i + 4 : i + 7);
        }
        const rebuyables = {};
        dilation.rebuyables.forEach((amount, i) => {
            rebuyables[i < 3 ? i + 1 : i + 8] = amount;
        });
        return {
            studies: dilation.studies,
            active: dilation.active,
            tachyonParticles: dec(dilation.tachyonParticles),
            dilatedTime: dec(dilation.dilatedTime),
            nextThreshold: dec(dilation.nextThreshold),
            baseTachyonGalaxies: dilation.baseFreeGalaxies,
            totalTachyonGalaxies: dilation.freeGalaxies,
            upgrades,
            rebuyables,
            lastEP: dec(dilation.lastEP),
        };
    }

    function convertGlyphUndo(undo) {
        const dilationRebuyables = {};
        const savedRebuyables = Array.isArray(undo.dilationRebuyables) ? undo.dilationRebuyables : [];
        for (let i = 0; i < 3; i++) {
            dilationRebuyables[i + 1] = num(savedRebuyables[i]);
        }
        const dilationStudies = Array.isArray(undo.dilationStudies) ? undo.dilationStudies : [];
        return {
            targetSlot: undo.targetSlot,
            am: dec(undo.am),
            ip: dec(undo.ip),
            ep: dec(undo.ep),
            tt: dec(undo.tt),
            ecs: undo.ecs,
            thisInfinityTime: undo.thisInfinityTime,
            thisInfinityRealTime: undo.thisInfinityRealTime,
            thisEternityTime: undo.thisEternityTime,
            thisEternityRealTime: undo.thisEternityRealTime,
            thisRealityTime: undo.thisRealityTime,
            thisRealityRealTime: undo.thisRealityRealTime,
            storedTime: undo.storedTime,
            dilationStudies: dilationStudies.reduce((bitmask, study) => bitmask + Math.pow(2, study), 0),
            dilationUpgrades: shiftLeft(undo.dilationUpgrades, 4),
            dilationRebuyables,
            tp: dec(undo.tp),
            dt: dec(undo.dt),
        };
    }

    function numberedObject(values) {
        const out = {};
        values.forEach((value, index) => {
            out[index + 1] = value;
        });
        return out;
    }

    function convertReality(p) {
        const reality = p.reality;
        const glyphs = reality.glyphs;
        const automator = reality.automator;

        const scripts = {};
        const savedScripts = Array.isArray(automator.scripts) ? automator.scripts : [];
        for (const script of savedScripts.filter(isPlainObject)) {
            scripts[script.id] = {
                id: script.id,
                name: String(script.name === undefined ? "" : script.name),
                content: replaceFullWidthDigits(String(script.content === undefined ? "" : script.content)),
            };
        }

        return {
            realityMachines: dec(reality.realityMachines),
            // Not part of the apps' own export. A save from before the apps tracked it has none,
            // and the most Reality Machines ever held is never below the amount held now.
            maxRM: decMax(reality.maxRM, reality.realityMachines),
            imaginaryMachines: reality.imaginaryMachines,
            iMCap: reality.iMCap,
            glyphs: {
                active: convertGlyphs(glyphs.active),
                inventory: convertGlyphs(glyphs.inventory),
                sac: glyphs.sac,
                // Undo entries the apps could not read back are dropped by them as well
                undo: (Array.isArray(glyphs.undo) ? glyphs.undo : [])
                    .filter(undo => isPlainObject(undo) && Array.isArray(undo.ecs))
                    .map(convertGlyphUndo),
                sets: glyphs.sets.map(set => ({ name: set.name, glyphs: convertGlyphs(set.glyphs) })),
                protectedRows: glyphs.protectedRows,
                filter: {
                    select: glyphs.filter.select,
                    trash: glyphs.filter.trash,
                    simple: glyphs.filter.basicEffectCount,
                    types: glyphs.filter.types,
                },
                createdRealityGlyph: glyphs.createdRealityGlyph,
                cosmetics: {
                    active: glyphs.cosmetics.active,
                    glowNotification: glyphs.cosmetics.glowNotification,
                    unlockedFromNG: glyphs.cosmetics.unlockedFromNG,
                    symbolMap: glyphs.cosmetics.symbolMap,
                    colorMap: glyphs.cosmetics.colorMap,
                },
            },
            initialSeed: reality.initialSeed,
            seed: reality.seed,
            secondGaussian: reality.secondGaussian,
            musicSeed: reality.musicSeed,
            musicSecondGaussian: reality.musicSecondGaussian,
            rebuyables: numberedObject(reality.rebuyables),
            // The web's first reality upgrade bit is 6 (after the rebuyables), the first imaginary one is 11
            upgradeBits: shiftLeft(reality.upgradeBits, 6),
            upgReqs: shiftLeft(reality.upgradeRequirementBits, 6),
            imaginaryUpgradeBits: shiftLeft(reality.imaginaryUpgradeBits, 11),
            imaginaryUpgReqs: shiftLeft(reality.imaginaryRequirementBits, 11),
            imaginaryRebuyables: numberedObject(reality.imaginaryRebuyables),
            reqLock: reality.reqLock,
            perks: reality.perks,
            respec: reality.respec,
            showGlyphSacrifice: reality.showGlyphSacrifice,
            showSidebarPanel: reality.showSidebarPanel,
            autoSort: p.auto.glyphSort,
            autoCollapse: p.auto.glyphCollapse,
            autoAutoClean: p.auto.glyphAutoClean,
            applyFilterToPurge: reality.applyFilterToPurge,
            moveGlyphsOnProtection: reality.moveGlyphsOnProtection,
            perkPoints: toNumber(reality.perkPoints),
            autoEC: p.auto.ec,
            lastAutoEC: p.auto.ecTimer,
            partEternitied: dec(reality.partEternitied),
            autoAchieve: p.auto.achievements,
            achTimer: p.auto.achTimer,
            gainedAutoAchievements: reality.gainedAutoAchievements,
            hasCheckedFilter: reality.hasCheckedFilter,
            automator: {
                state: {
                    mode: automator.state.mode,
                    topLevelScript: automator.state.topLevelScript,
                    editorScript: automator.state.editorScript,
                    repeat: automator.state.repeat,
                    forceRestart: automator.state.forceRestart,
                    followExecution: automator.state.followExecution,
                    stack: automator.state.stack,
                },
                scripts,
                constants: automator.constants,
                constantSortOrder: automator.constantSortOrder,
                execTimer: automator.execTimer,
                type: automator.type,
                forceUnlock: automator.forceUnlock,
                // The apps order two of the info panes the other way round
                currentInfoPane: [0, 1, 2, 4, 3, 5, 6, 7][automator.currentInfoPane] || 0,
            },
        };
    }

    function convertBlackHoles(p) {
        return p.blackHole.slice(0, 2).map(blackHole => ({
            id: blackHole.id,
            intervalUpgrades: blackHole.intervalUpgrades,
            powerUpgrades: blackHole.powerUpgrades,
            durationUpgrades: blackHole.durationUpgrades,
            phase: num(blackHole.phase) / 1000,
            active: blackHole.active,
            unlocked: blackHole.unlocked,
            activations: blackHole.activations,
        }));
    }

    function convertCelestials(p) {
        const { teresa, effarig, enslaved, v, ra, laitela, pelle } = p.celestials;

        const pelleRebuyables = {};
        PELLE_REBUYABLE_NAMES.forEach((name, index) => {
            pelleRebuyables[name] = num(pelle.rebuyables[index]);
        });

        const rifts = {};
        for (const name of PELLE_RIFT_NAMES) {
            const rift = pelle.rifts[name];
            const out = {};
            // Chaos is filled with a plain number on the web
            out.fill = name === "chaos" ? toNumber(rift.fill) : dec(rift.fill);
            out.active = rift.active;
            if (name === "decay") out.percentageSpent = rift.percentageSpent;
            out.reducedTo = rift.reducedTo;
            rifts[name] = out;
        }

        return {
            teresa: {
                pouredAmount: teresa.pouredAmount,
                quoteBits: teresa.quoteBits,
                unlockBits: teresa.unlockBits,
                run: teresa.run,
                bestRunAM: dec(teresa.bestRunAM),
                bestAMSet: convertGlyphs(teresa.bestAMSet, true),
                perkShop: teresa.perkShop,
                lastRepeatedMachines: dec(teresa.lastRepeatedMachines),
            },
            effarig: {
                relicShards: toNumber(effarig.relicShards),
                unlockBits: effarig.unlockBits,
                run: effarig.run,
                quoteBits: effarig.quoteBits,
                glyphWeights: effarig.glyphWeights,
                // Adjusting the weights automatically is the reward of Achievement 165
                autoAdjustGlyphWeights: isAchievementUnlocked(p, 165) && Boolean(effarig.autoAdjustGlyphWeights),
            },
            enslaved: {
                isStoring: enslaved.isStoring,
                stored: enslaved.stored,
                isStoringReal: enslaved.isStoringReal,
                storedReal: enslaved.storedReal,
                autoStoreReal: enslaved.autoStoreReal,
                isAutoReleasing: enslaved.isAutoReleasing,
                quoteBits: enslaved.quoteBits,
                unlocks: enslaved.unlocks,
                run: enslaved.run,
                completed: enslaved.completed,
                tesseracts: enslaved.tesseracts,
                hasSecretStudy: enslaved.hasSecretStudy,
                feltEternity: enslaved.feltEternity,
                progressBits: enslaved.progressBits,
                hintBits: enslaved.hintBits,
                hintUnlockProgress: enslaved.hintUnlockProgress,
                glyphHintsGiven: enslaved.glyphHintsGiven,
                zeroHintTime: enslaved.zeroHintTime,
            },
            v: {
                unlockBits: v.unlockBits,
                run: v.run,
                quoteBits: v.quoteBits,
                runUnlocks: v.runUnlocks,
                goalReductionSteps: v.goalReductionSteps,
                STSpent: v.STSpent,
                runGlyphs: v.runGlyphs.map(glyphs => convertGlyphs(glyphs, true)),
                runRecords: v.runRecords,
                wantsFlipped: v.wantsFlipped,
            },
            ra: {
                pets: ra.pets,
                alchemy: ra.alchemy,
                highestRefinementValue: ra.highestRefinementValue,
                quoteBits: ra.quoteBits,
                momentumTime: ra.momentumTime,
                unlockBits: ra.unlockBits,
                run: ra.run,
                charged: INFINITY_UPGRADE_NAMES.filter((_, bit) => hasBit(ra.chargedBits, bit)),
                disCharge: ra.discharge,
                peakGamespeed: ra.peakGamespeed,
                petWithRemembrance: ra.petWithRemembrance <= 0 ? "" : RA_PET_NAMES[ra.petWithRemembrance - 1] || "",
            },
            laitela: {
                darkMatter: dec(laitela.darkMatter),
                maxDarkMatter: dec(laitela.maxDarkMatter),
                run: laitela.run,
                dimensions: laitela.dimensions.map(dimension => ({
                    amount: dec(dimension.amount),
                    intervalUpgrades: dimension.intervalUpgrades,
                    powerDMUpgrades: dimension.powerDMUpgrades,
                    powerDEUpgrades: dimension.powerDEUpgrades,
                    timeSinceLastUpdate: dimension.timeSinceLastUpdate,
                    ascensionCount: dimension.ascensions,
                })),
                entropy: laitela.entropy,
                thisCompletion: laitela.thisCompletion,
                fastestCompletion: laitela.fastestCompletion,
                difficultyTier: laitela.difficultyTier,
                darkMatterMult: laitela.darkMatterMult,
                darkEnergy: laitela.darkEnergy,
                quoteBits: laitela.quoteBits,
                singularitySorting: laitela.singularitySorting,
                singularities: laitela.singularities,
                singularityCapIncreases: laitela.singularityCapIncreases,
                lastCheckedMilestones: laitela.lastCheckedMilestones,
                milestoneGlow: laitela.milestoneGlow,
            },
            pelle: {
                doomed: pelle.doomed,
                upgrades: pelle.upgrades,
                remnants: pelle.remnants,
                realityShards: dec(pelle.realityShards),
                records: {
                    totalAntimatter: dec(pelle.records.totalAntimatter),
                    totalInfinityPoints: dec(pelle.records.totalInfinityPoints),
                    totalEternityPoints: dec(pelle.records.totalEternityPoints),
                },
                rebuyables: pelleRebuyables,
                rifts,
                progressBits: pelle.progressBits,
                galaxyGenerator: pelle.galaxyGenerator,
                quoteBits: pelle.quoteBits,
                collapsed: pelle.collapsed,
                showBought: pelle.showBought,
            },
        };
    }

    function convertOptions(p) {
        const options = p.options;
        const offlineProgress = typeof options.offlineProgress === "boolean"
            ? options.offlineProgress
            : options.offlineProgress !== "DISABLED";
        return {
            news: {
                enabled: options.news.enabled,
                repeatBuffer: options.news.repeatBuffer,
                AIChance: options.news.AIChance,
                speed: options.news.speed,
                includeAnimated: options.news.includeAnimated,
            },
            notation: webNotation(options.notation),
            notationDigits: {
                comma: options.notationDigits.comma,
                notation: options.notationDigits.notation,
            },
            retryChallenge: options.retryChallenge,
            retryCelestial: options.retryCelestial,
            showAllChallenges: options.showAllChallenges,
            cloudEnabled: options.cloudEnabled,
            hideGoogleName: options.hideGoogleName,
            showCloudModal: options.showCloudModal,
            forceCloudOverwrite: options.forceCloudOverwrite,
            syncSaveIntervals: options.syncSaveIntervals,
            hotkeys: options.hotkeys,
            // The apps keep their own theme as a device setting, which is not part of the save;
            // these are the web themes the save carries
            themeClassic: options.themeClassic,
            themeModern: options.themeModern,
            updateRate: options.updateRate,
            newUI: options.newUI,
            offlineProgress,
            loadBackupWithoutOffline: options.loadBackupWithoutOffline,
            automaticTabSwitching: options.automaticTabSwitching,
            respecIntoProtected: options.respecIntoProtected,
            offlineTicks: options.offlineTicks,
            hibernationCatchup: options.hibernationCatchup,
            statTabResources: options.statTabResources,
            multiplierTab: {
                currTab: options.multiplierTab.currTab,
                showAltGroup: options.multiplierTab.showAltGroup,
                replacePowers: options.multiplierTab.replacePowers,
            },
            autosaveInterval: options.autosaveInterval,
            showTimeSinceSave: options.showTimeSinceSave,
            saveFileName: options.saveFileName,
            exportedFileCount: options.exportedFileCount,
            hideCompletedAchievementRows: options.hideCompletedAchievementRows,
            glyphTextColors: options.glyphTextColors,
            headerTextColored: options.headerTextColored,
            showNewGlyphIcon: options.showNewGlyphIcon,
            showUnequippedGlyphIcon: options.showUnequippedGlyphIcon,
            highContrastRarity: options.highContrastRarity,
            swapGlyphColors: options.swapGlyphColors,
            hideAlterationEffects: options.hideAlterationEffects,
            ignoreGlyphEffects: options.ignoreGlyphEffects,
            ignoreGlyphLevel: options.ignoreGlyphLevel,
            ignoreGlyphRarity: options.ignoreGlyphRarity,
            glyphBG: options.glyphBG,
            glyphBorders: options.glyphBorders,
            showHintText: {
                showPercentage: options.showHintText.showPercentage,
                achievements: options.showHintText.achievements,
                achievementUnlockStates: options.showHintText.achievementUnlockStates,
                challenges: options.showHintText.challenges,
                studies: options.showHintText.studies,
                glyphEffectDots: options.showHintText.glyphEffectDots,
                realityUpgrades: options.showHintText.realityUpgrades,
                perks: options.showHintText.perks,
                alchemy: options.showHintText.alchemy,
                glyphInfoType: options.showHintText.glyphInfoType,
                showGlyphInfoByDefault: options.showHintText.showGlyphInfoByDefault,
            },
            // Web options for something the apps do differently have no setting there, so they are
            // written as what the apps do, never as the stored value (whose default is "on"): the web
            // then behaves the way the app did. The apps play no Eternity or Dilation animation.
            animations: {
                bigCrunch: options.animations.bigCrunch,
                eternity: false,
                dilation: false,
                tachyonParticles: options.animations.tachyonParticles,
                reality: options.animations.reality,
                background: options.animations.background,
                blobSnowflakes: options.animations.blobSnowflakes,
                blobHole: options.animations.blobHole,
            },
            confirmations: {
                armageddon: options.confirmations.armageddon,
                sacrifice: options.confirmations.sacrifice,
                challenges: options.confirmations.challengeStart,
                exitChallenge: options.confirmations.challengeExit,
                eternity: options.confirmations.eternity,
                dilation: options.confirmations.dilation,
                resetReality: options.confirmations.realityReset,
                glyphReplace: options.confirmations.glyphReplace,
                glyphSacrifice: options.confirmations.glyphSacrifice,
                // One web confirmation for both purges, two in the apps: on if either is
                autoClean: options.confirmations.glyphPurge || options.confirmations.harshAutoClean,
                sacrificeAll: options.confirmations.sacrificeAll,
                glyphSelection: options.confirmations.glyphSelection,
                glyphUndo: options.confirmations.glyphUndo,
                deleteGlyphSetSave: options.confirmations.deleteGlyphSetSave,
                // The apps never ask before these five
                glyphRefine: false,
                bigCrunch: false,
                replicantiGalaxy: false,
                antimatterGalaxy: false,
                dimensionBoost: false,
                // The apps have no block editor to switch to (the web's default), and always ask
                // before a shop respec
                switchAutomatorMode: true,
                respecIAP: true,
            },
            awayProgress: {
                antimatter: options.awayProgress.antimatter,
                dimensionBoosts: options.awayProgress.dimensionBoosts,
                antimatterGalaxies: options.awayProgress.antimatterGalaxies,
                infinities: options.awayProgress.infinities,
                infinityPoints: options.awayProgress.infinityPoints,
                replicanti: options.awayProgress.replicanti,
                replicantiGalaxies: options.awayProgress.replicantiGalaxies,
                eternities: options.awayProgress.eternities,
                eternityPoints: options.awayProgress.eternityPoints,
                tachyonParticles: options.awayProgress.tachyonParticles,
                dilatedTime: options.awayProgress.dilatedTime,
                tachyonGalaxies: options.awayProgress.tachyonGalaxies,
                timeTheorems: options.awayProgress.timeTheorems,
                achievementCount: options.awayProgress.achievementCount,
                realities: options.awayProgress.realities,
                realityMachines: options.awayProgress.realityMachines,
                imaginaryMachines: options.awayProgress.imaginaryMachines,
                relicShards: options.awayProgress.relicShards,
                darkMatter: options.awayProgress.darkMatter,
                darkEnergy: options.awayProgress.darkEnergy,
                singularities: options.awayProgress.singularities,
                celestialMemories: options.awayProgress.celestialMemories,
                blackHole: options.awayProgress.blackHole,
                realityShards: options.awayProgress.realityShards,
            },
            hiddenTabBits: options.hiddenTabBits,
            hiddenSubtabBits: options.hiddenSubtabBits,
            // The apps have tabs the web does not
            lastOpenTab: options.lastOpenTab > 10 ? 0 : options.lastOpenTab,
            lastOpenSubtab: options.lastOpenSubtab,
            perkLayout: options.perkLayout,
            perkPhysicsEnabled: options.perkPhysicsEnabled,
            automatorEvents: {
                newestFirst: options.automatorEvents.newestFirst,
                timestampType: options.automatorEvents.timestampType,
                maxEntries: options.automatorEvents.maxEntries,
                clearOnReality: options.automatorEvents.clearOnReality,
                clearOnRestart: options.automatorEvents.clearOnRestart,
            },
            invertTTgenDisplay: options.invertTTgenDisplay,
            autoRealityForFilter: options.autoRealityForFilter,
        };
    }

    function checkSave(save) {
        if (!isPlainObject(save)) {
            throw new Error("This is not a mobile save.");
        }
        const dimensions = save.dimensions;
        const isCurrentFormat = isPlainObject(dimensions) && Array.isArray(dimensions.antimatter) &&
            isPlainObject(save.challenge) && isPlainObject(save.records) && isPlainObject(save.auto);
        if (!isCurrentFormat || LEGACY_KEYS.some(key => key in save)) {
            throw new Error("This save comes from an old version of the app. " +
                "Load it in the current version of the app and export it again.");
        }
    }

    // Takes the parsed JSON of a mobile save and returns the object the web version saves
    function convertPlayer(save) {
        checkSave(save);
        const p = withDefaults(save, defaultPlayer());
        // The lists the conversion searches must not hold the nulls a broken save can carry
        p.timestudy.studies = p.timestudy.studies.filter(study => typeof study === "number");

        return {
            antimatter: dec(p.antimatter),
            dimensions: convertDimensions(p),
            // A web-only toggle the apps have no counterpart for: the web's default, as the apps write
            buyUntil10: true,
            sacrificed: dec(p.sacrificed),
            achievementBits: webAchievementBits(p.achievements),
            secretAchievementBits: p.secretAchievements,
            infinityUpgrades: convertInfinityUpgrades(p),
            infinityRebuyables: p.breakInfinityRebuyables,
            challenge: convertChallenges(p),
            auto: convertAutobuyers(p),
            infinityPoints: dec(p.infinityPoints),
            infinities: dec(p.infinities),
            infinitiesBanked: dec(p.bankedInfinities),
            dimensionBoosts: p.dimensionBoosts,
            galaxies: p.galaxies,
            news: convertNews(p),
            lastUpdate: p.lastUpdate,
            chall2Pow: toNumber(p.challenge.normal.c2Pow),
            chall3Pow: dec(p.challenge.normal.c3Pow),
            matter: dec(p.matter),
            chall9TickspeedCostBumps: p.challenge.normal.c9TickspeedCostBumps,
            chall8TotalSacrifice: dec(p.challenge.normal.c8TotalSacrifice),
            ic2Count: p.challenge.infinity.ic2Count,
            partInfinityPoint: p.partInfinityPoint,
            partInfinitied: p.partInfinitied,
            break: p.brake,
            secretUnlocks: {
                themes: p.secretUnlocks.themes,
                viewSecretTS: p.secretUnlocks.viewSecretTS,
                cancerAchievements: p.secretUnlocks.cancerAchievements,
            },
            shownRuns: {
                Reality: p.shownRuns.reality,
                Eternity: p.shownRuns.eternity,
                Infinity: p.shownRuns.infinity,
            },
            requirementChecks: convertRequirementChecks(p),
            records: convertRecords(p),
            speedrun: convertSpeedrun(p),
            IPMultPurchases: p.ipMultUpgrades,
            version: 25,
            infinityPower: dec(p.infinityPower),
            postC4Tier: p.challenge.infinity.ic4Tier,
            eternityPoints: dec(p.eternityPoints),
            eternities: dec(p.eternities),
            eternityUpgrades: bitsToList(p.eternityUpgradeBits, 1),
            epmultUpgrades: p.epMultUpgrades,
            timeShards: dec(p.timeShards),
            totalTickGained: p.totalTickGained,
            totalTickBought: p.totalTickBought,
            replicanti: convertReplicanti(p),
            timestudy: convertTimestudy(p),
            eternityChalls: convertEternityChalls(p),
            respec: p.respec,
            eterc8ids: p.challenge.eternity.ec8InfinityDimensionPurchasesLeft,
            eterc8repl: p.challenge.eternity.ec8ReplicantiPurchasesLeft,
            dilation: convertDilation(p),
            realities: toNumber(p.realities),
            partSimulatedReality: p.reality.partSimulated,
            reality: convertReality(p),
            blackHole: convertBlackHoles(p),
            blackHolePause: p.blackHolePause,
            blackHoleAutoPauseMode: p.blackHoleAutoPauseMode,
            blackHolePauseTime: p.blackHolePauseTime,
            blackHoleNegative: p.blackHoleNegative,
            celestials: convertCelestials(p),
            isGameEnd: p.isGameEnd,
            creditsFinished: p.creditsFinished,
            tabNotifications: [],
            // The rest of the web-only state is written as the apps write it: no tab notification
            // counts as shown, and (below) the shop keeps the web's defaults
            triggeredTabNotificationBits: 0,
            // The tutorial is written as finished (6 is past its last step), as the iOS app does.
            // The apps can leave it at an early step in a late save, and the web would then pick
            // it up from there and highlight a button the player has long been using.
            tutorialState: 6,
            tutorialActive: false,
            options: convertOptions(p),
            IAP: {},
        };
    }

    // ---------------------------------------------------------------------------------------
    // Save string encoding
    // ---------------------------------------------------------------------------------------

    function base64ToBytes(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    function bytesToBase64(bytes) {
        let binary = "";
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
        }
        return btoa(binary);
    }

    // Both save formats swap the characters a double click would not select out of the base64
    function unescapeBase64(text) {
        return text.replace(/0c/g, "/").replace(/0b/g, "+").replace(/0a/g, "0");
    }

    function escapeBase64(base64) {
        return base64.replace(/=+$/g, "").replace(/0/g, "0a").replace(/\+/g, "0b").replace(/\//g, "0c");
    }

    // The text between a save's prefix and "EndOfSavefile", whatever surrounds the save
    function saveBody(text, start) {
        const startIndex = text.indexOf(start);
        const endIndex = text.indexOf(SAVE_END, startIndex + start.length);
        if (endIndex === -1) {
            throw new Error("The save is incomplete: its end is missing. Make sure the whole save was copied.");
        }
        return text.substring(startIndex + start.length + MOBILE_VERSION.length, endIndex);
    }

    // Returns the JSON of a mobile save string
    function decodeMobileSave(input) {
        // Long saves are split into numbered parts by some apps when shared
        const text = input.replace(/\s*save_part_\d+\s*/g, "").replace(/\s+/g, "");
        if (text.includes(PC_START)) {
            throw new Error("This is already a PC save.");
        }
        let base64;
        if (text.includes(APPLE_START)) {
            base64 = unescapeBase64(saveBody(text, APPLE_START));
        } else if (text.includes(ANDROID_START)) {
            base64 = unescapeBase64(saveBody(text, ANDROID_START));
        } else if (text.includes(ANDROID_OLD_START)) {
            base64 = text.substring(text.indexOf(ANDROID_OLD_START)).replace(/-/g, "+").replace(/_/g, "/");
        } else {
            throw new Error("This is not a mobile save.");
        }
        try {
            return pako.ungzip(base64ToBytes(base64), { to: "string" });
        } catch (error) {
            throw new Error("The save could not be read. Make sure the whole save was copied.");
        }
    }

    // Returns the PC save string of the given JSON
    function encodePcSave(json) {
        const compressed = pako.deflate(new TextEncoder().encode(json));
        return PC_START + PC_VERSION + escapeBase64(bytesToBase64(compressed)) + SAVE_END;
    }

    // Mobile save string in, PC save string out
    function convert(mobileSave) {
        const json = decodeMobileSave(mobileSave);
        let save;
        try {
            save = JSON.parse(json);
        } catch (error) {
            throw new Error("The save is damaged and could not be read.");
        }
        return encodePcSave(JSON.stringify(convertPlayer(save)));
    }

    return { convert, convertPlayer, decodeMobileSave, encodePcSave };
})();

if (typeof document !== "undefined") {
    const mobileSaveTextarea = document.getElementById("mobile_save");
    const pcSaveTextarea = document.getElementById("pc_save");
    const statusElement = document.getElementById("status");
    const copyButton = document.getElementById("copy");

    const setStatus = (text, isError) => {
        statusElement.textContent = text;
        statusElement.style.color = isError ? "#c62828" : "#2e7d32";
    };

    window.onMobileSaveInput = () => {
        const mobileSave = mobileSaveTextarea.value.trim();
        pcSaveTextarea.value = "";
        copyButton.disabled = true;
        if (mobileSave === "") {
            setStatus("", false);
            return;
        }
        try {
            pcSaveTextarea.value = MobileToPcSave.convert(mobileSave);
            copyButton.disabled = false;
            setStatus("Converted. Import the PC save in the game's Options tab.", false);
        } catch (error) {
            console.error(error);
            setStatus(error.message, true);
        }
    };

    window.copyPcSave = () => {
        if (pcSaveTextarea.value === "") return;
        const onCopied = () => setStatus("Copied to clipboard.", false);
        const fallback = () => {
            pcSaveTextarea.select();
            document.execCommand("copy");
            onCopied();
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(pcSaveTextarea.value).then(onCopied, fallback);
        } else {
            fallback();
        }
    };
}

if (typeof module !== "undefined") {
    module.exports = MobileToPcSave;
}
