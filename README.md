# CCSynth

Simulateur de synthétiseur analogique soustractif en Angular 22, rendu 3D avec Babylon.js 9 ou 2D (SVG/HTML), jouable au clavier MIDI (Web MIDI API), à la souris ou au clavier d'ordinateur.

## Démarrage

```bash
npm install
npm start          # http://localhost:4200
npm test           # tests unitaires (Vitest)
npm run build
```

Web MIDI exige un contexte sécurisé (`localhost` ou HTTPS) et un navigateur compatible (Chrome, Edge, Firefox récent ; pas Safari). Cliquer sur « Allumer le synthé » démarre l'audio et demande l'accès MIDI ; les claviers branchés à chaud sont détectés automatiquement.

## Architecture

```
src/app/
  core/synth/
    synth-params.ts        Descripteurs de paramètres (source unique : UI, moteur, CC MIDI)
    synth-patch.store.ts   État du patch (signals), chargement des presets
    synth-presets.ts       Presets d'usine (piano électrique, orgue, guitare, basses, lead, cordes…)
    synth-engine.service.ts  Moteur Web Audio : polyphonie 16 voix, LFO global, pitch bend
    voice.ts               Voix : 3 VCO -> VCF passe-bas -> VCA, 2 ADSR
  core/midi/
    midi-message.ts        Décodage des messages MIDI (fonction pure, testée)
    midi-input.service.ts  Accès Web MIDI, sélection d'entrée, hot-plug
    midi-mapping*.ts       Associations CC -> paramètre, MIDI learn, persistance localStorage
  core/input/
    performance.service.ts      Agrège les sources de notes et pilote le moteur
    computer-keyboard.service.ts  Clavier PC (event.code : AZERTY et QWERTY)
  scene/                   Babylon.js (chargé en différé via @defer)
    synth-stage.ts         Scène : boîtier, panneau, potentiomètres, clavier, LCD, LED
    knob.ts, keyboard-3d.ts
    babylon-setup.ts       Enregistrement explicite des extensions Babylon 9 (tree-shaking)
  flat/                    Vue 2D (SVG/HTML, sans WebGL, chargée en différé)
    synth-panel-2d.*       Panneau, afficheur, LED MIDI, clavier
    knob-2d.component.ts   Potentiomètre SVG (souris, tactile, clavier, lecteur d'écran)
    keyboard-2d.component.ts  Clavier 4 octaves multi-touch avec glissando
  core/ui/panel-display.service.ts  Texte de l'afficheur et mode de vue 2D/3D (communs aux deux rendus)
  core/audio/              AudioContext partagé, bus de sortie du synthé analogique
  core/workspace/          Écran affiché (analogique / modulaire)
  core/midi/midi-routing*  Routage des entrées MIDI vers les synthés
  core/modular/
    modular-defs.ts        Catalogue des modules (réglages, ports, polyphonie, disposition)
    modular-patch*.ts      Patch (fonctions pures testées) et store persistant
    modular-runtimes.ts    Implémentation Web Audio de chaque module, par voix
    modular-engine.service.ts  Synchronise le patch avec le graphe audio
  modular/                 Écran du rack : modules, câbles SVG, oscilloscope, clavier
public/worklets/           Processeurs AudioWorklet (ADSR, S&H, séquenceur)
  ui/control-bar.*         Barre HTML : entrée MIDI, octave, init, panic
```

## Synthèse

- 3 VCO : forme d'onde (SIN, TRI, SAW, SQR), octave (-2..+2), désaccord (±50 ct), niveau
- VCF passe-bas : coupure, résonance, quantité d'enveloppe
- Enveloppes ADSR filtre et amplitude
- LFO : 5 formes d'onde (sinus, triangle, carré, dent de scie montante, rampe descendante), vitesse, profondeur, destination (VCO, VCF, VCA)

## Presets

Menu « Preset » de la barre : Piano électrique, Orgue, Guitare pincée, Basse synthé, Basse acide, Lead synthé, Cordes, Nappe, Cuivres, Flûte, Cloche. Ce sont des approximations soustractives (3 VCO, un filtre, deux enveloppes), pas des échantillons. « modifié » s'affiche dès qu'un potentiomètre s'écarte du preset chargé ; « Init patch » revient au patch par défaut.

## MIDI

| Message | Effet |
|---|---|
| Note On/Off (vélocité) | Jeu polyphonique |
| Pitch bend | ±2 demi-tons |
| CC1 molette | Ajoute à la profondeur du LFO |
| CC7 | Volume |
| CC64 | Pédale de sustain |
| CC71 / CC74 | Résonance / coupure (associations par défaut, modifiables par MIDI learn) |
| CC120 / CC123 | Coupe toutes les notes |
| Program Change n | Charge le n-ième preset (ordre de la liste, 0 = Piano électrique) |

### MIDI learn

Bouton « MIDI Learn » : cliquer un potentiomètre 3D (anneau orange), puis tourner un knob du clavier MIDI ; l'association apparaît sur l'afficheur (anneau vert = potentiomètre associé). Un knob ne pilote qu'un potentiomètre et inversement. « Dissocier » retire l'association du potentiomètre choisi, « Défaut » restaure CC7/71/74, Échap ou un nouveau clic sur le bouton termine. Les associations sont sauvegardées dans le navigateur et priment sur les CC standards (molette, sustain). Les knobs doivent envoyer des CC absolus (0–127).

## Synthé modulaire

Onglets « Analogique / Modulaire » de la barre : les deux synthés tournent en même temps, l'écran choisi est mémorisé. Le modulaire est un rack 2D de modules reliés par des câbles :

| Module | Rôle |
|---|---|
| MIDI → CV | Notes du clavier en V/OCT, GATE, VEL, MOD ; VOICES règle la polyphonie (1 à 8) |
| VCO, NOISE, LFO | Sources (LFO : sorties bipolaire et unipolaire) |
| VCF, VCA, MIXER | Filtre LP/HP/BP (CV, suivi de clavier), amplificateur, mélangeur 4 voies |
| ADSR, S & H, SEQUENCER | Enveloppe, échantillonneur-bloqueur, séquenceur 8 pas (AudioWorklets) |
| DELAY, REVERB | Effets |
| SCOPE, OUTPUT | Oscilloscope, sortie stéréo (R libre : L des deux côtés) |
| ANALOG IN | Sortie du synthé analogique |

- **Câbler** : glisser d'une sortie vers une entrée (ou l'inverse). Une entrée ne reçoit qu'un câble ; tirer un câble depuis son entrée le déplace, le lâcher dans le vide le retire. Couleurs : orange = audio, violet = hauteur, jaune = gate, turquoise = CV.
- **Polyphonie** façon VCV Rack : chaque module prend le nombre de voix de ses entrées (badge « 6× ») ; un câble polyphonique vers un module mono (delay, reverb, sortie…) somme les voix.
- **ANALOG IN** : tant qu'il est câblé, le synthé analogique ne sort plus directement mais passe par le patch.
- Modules déplacés par leur titre, retirés par « × », patch sauvegardé dans le navigateur. « Patch par défaut » recharge un patch soustractif complet.

## Entrées MIDI

Toutes les entrées sont écoutées. Le menu des entrées MIDI de la barre route chaque clavier vers l'écran affiché (par défaut), l'analogique, le modulaire, les deux, ou l'ignore (mémorisé par entrée). Un Note Off va toujours au synthé qui a reçu la note. Le clavier PC joue le synthé de l'écran affiché ; « Panic » coupe les deux.

## Vue 2D

Bouton « Vue 2D / 3D » de la barre (choix mémorisé). La vue 2D est imposée si WebGL est indisponible. Elle reprend le panneau de face avec les mêmes gestes que la 3D, se lit au lecteur d'écran, s'utilise au clavier (Tab puis ↑/↓, Page ↑/↓, Début/Fin, Entrée = valeur par défaut ; ←/→ restent dédiées à l'octave) et s'adapte aux écrans de téléphone. Le chunk 2D pèse ~16 kB, contre ~920 kB pour Babylon.js, qui n'est alors pas chargé.

## Interaction 3D

Glisser verticalement sur un potentiomètre (Maj = réglage fin), molette, double-clic = valeur par défaut, clic sur un sélecteur = option suivante. Clavier PC : rangée Z/W..M (octave courante), rangée Q/A..I (octave suivante), flèches gauche/droite pour changer d'octave.

## Déploiement

Image Docker `ccmlits/ccsynth` : build Angular (tests compris), servi par Nginx non privilégié sur le port 8080. Publiée comme les autres images du serveur, pour `linux/amd64` et `linux/arm64`, après un `docker login` :

```bash
docker buildx build --push --platform linux/amd64,linux/arm64 -t ccmlits/ccsynth:0.1.0 .
```

Sur le serveur, le conteneur rejoint `apps-network` sans publier de port ; nginx-proxy-manager relaie le sous-domaine vers `ccsynth:8080` (scheme `http`), avec *Force SSL* : Web MIDI exige HTTPS.
