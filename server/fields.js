/**
 * The fields people make videos about. A field says where Terry looks for papers, what counts as relevant,
 * the parts of the field that the app shows, and the topics it counts under Trends.
 * Someone can also describe a field in their own words. An AI then fills in the same things (ai/terry_ai/fields.py).
 */
export const OWN_FIELD = 'own'
export const MAX_FIELD = 600

const list = (text) => text.split(',').map((item) => item.trim())
const area = (id, name, about) => ({ id, name, about })

/** What is relevant, as text the person can edit in Settings. */
const rubricOf = ({ scope, areas }) =>
  [
    ...areas.map(({ id, about }) => `- 60 to 100: ${about}. The newer and more central the idea, the higher. Area: ${id}`),
    `- Under 50: anything outside ${scope}. Area: other`,
  ].join('\n')

/**
 * `arxiv.all`: every new paper of these categories. `arxiv.matching`: only papers there that use a search word.
 * `biorxiv` and `medrxiv`: categories, where only papers with a search word count. `preprintWords`: they need one of these words instead.
 */
const PRESETS = [
  {
    id: 'ai-neuro', name: 'AI and neuroscience', about: 'AI inspired by the brain, brain-computer interfaces, and AI that reads brain data.', scope: 'AI and neuroscience',
    arxiv: { all: ['q-bio.NC', 'cs.NE'], matching: ['cs.AI', 'cs.LG', 'cs.CL', 'cs.CV', 'cs.RO', 'cs.HC', 'eess.SP'] },
    biorxiv: ['neuroscience'],
    preprintWords: list('neural network, deep learning, machine learning, artificial intelligence, language model, reinforcement learning, transformer, foundation model, decoder, brain-computer, brain-machine'),
    keywords: list('spiking neural network, neuromorphic, hippocampus, hippocampal, predictive coding, brain-inspired, synaptic plasticity, dendritic, brain-computer interface, brain-machine interface, neural decoding, intracortical, EEG, fMRI, connectome'),
    areas: [area('core', 'Brain-inspired AI'), area('bci', 'Brain-computer interfaces'), area('brain_data', 'AI for brain data')],
    rubric: `- 75 to 100: core. New AI inspired by a neuroscience discovery, such as spiking networks or hippocampus-inspired memory. Area: core
- 55 to 85: brain-computer interfaces that use AI. Area: bci
- 55 to 85: AI used to analyze brain data. Area: brain_data
- Under 50: general AI, or neuroscience with no AI link. Area: other`,
    topics: list('spiking networks, neuromorphic chips, energy efficiency, memory models, hippocampus, predictive coding, attention, reinforcement learning, dopamine and reward, continual learning, plasticity, sleep and replay, dendrites, cortical columns, navigation, embodied AI, world models, language models, vision, hearing, touch, motor control, speech decoding, handwriting decoding, neural decoding, brain implants, wearable sensing, EEG, fMRI, ultrasound, electrophysiology, connectome, brain simulation, foundation models, epilepsy, mental health, neurodegeneration, sleep, consciousness, learning rules'),
  },
  {
    id: 'ai', name: 'Artificial intelligence', about: 'Language models, AI agents, image and video models, and how safe they are.', scope: 'artificial intelligence',
    arxiv: { all: [], matching: ['cs.AI', 'cs.LG', 'cs.CL', 'cs.CV', 'cs.MA', 'stat.ML'] },
    keywords: list('large language model, AI agent, agentic, reasoning model, chain-of-thought, world model, multimodal model, vision-language, diffusion model, text-to-image, text-to-video, foundation model, interpretability, jailbreak, hallucination, AI safety, alignment, open-weight, long context, code generation'),
    areas: [
      area('models', 'Models and reasoning', 'new language or multimodal models, training methods, and work on how models reason or remember'),
      area('agents', 'Agents and tools', 'AI that acts: agents, tool use, coding, images, video and new uses of AI'),
      area('safety', 'Safety and understanding', 'AI safety, failures, bias, interpretability and effects on people'),
    ],
    topics: list('language models, reasoning, agents, tool use, coding, memory, long context, small models, open models, training data, fine-tuning, reinforcement learning, efficiency, multimodal models, image generation, video generation, speech and audio, world models, evaluation, hallucination, safety, alignment, interpretability, bias and fairness, privacy, education, work and jobs, science with AI, health and AI, human-AI interaction'),
  },
  {
    id: 'robotics', name: 'Robotics', about: 'Robots that walk, grip and learn, drones and self-driving cars.', scope: 'robotics',
    arxiv: { all: [], matching: ['cs.RO', 'eess.SY', 'cs.AI', 'cs.LG', 'cs.CV'] },
    keywords: list('humanoid, legged, quadruped, manipulation, dexterous, robot learning, grasping, soft robot, drone, quadrotor, autonomous driving, exoskeleton, tactile, teleoperation, vision-language-action, sim-to-real, swarm, surgical robot, human-robot'),
    areas: [
      area('bodies', 'Robot bodies', 'new robot bodies, hands, sensors and materials'),
      area('learning', 'Robots that learn', 'how robots learn, plan and understand the world'),
      area('uses', 'Robots at work', 'robots in use: driving, flying, surgery, factories, homes and working with people'),
    ],
    topics: list('humanoids, legged robots, robot hands, soft robots, drones, self-driving, exoskeletons, surgical robots, home robots, factory robots, swarms, underwater robots, space robots, bio-inspired robots, touch sensing, vision, navigation, motion planning, imitation learning, reinforcement learning, simulation, foundation models, teleoperation, human-robot interaction, safety, farming'),
  },
  {
    id: 'security', name: 'Cybersecurity', about: 'Attacks, defenses, privacy, encryption and the security of AI.', scope: 'cybersecurity and privacy',
    arxiv: { all: ['cs.CR'], matching: ['cs.NI', 'cs.SE', 'cs.AI', 'cs.LG', 'cs.HC', 'cs.CY'] },
    keywords: list('malware, ransomware, phishing, vulnerability, exploit, side-channel, post-quantum, encryption, intrusion detection, prompt injection, jailbreak, backdoor attack, supply chain attack, deepfake, privacy attack, fuzzing, authentication, zero-day'),
    areas: [
      area('attacks', 'Attacks and weaknesses', 'new attacks, weaknesses and how they were found'),
      area('defense', 'Defense and privacy', 'defenses, encryption, privacy and safer systems'),
      area('ai', 'Security of AI', 'attacks on AI systems, and AI used for attack or defense'),
    ],
    topics: list('malware, ransomware, phishing, web security, mobile security, cloud security, hardware attacks, side channels, encryption, post-quantum, passwords and sign-in, privacy, tracking, anonymity, deepfakes, prompt injection, AI attacks, AI defense, supply chain, open source, fuzzing, network security, smart devices, cars, critical infrastructure, blockchain, human error, digital forensics'),
  },
  {
    id: 'brain', name: 'Neuroscience and psychology', about: 'Memory, sleep, emotion, behavior and how the brain works.', scope: 'neuroscience and psychology',
    arxiv: { all: ['q-bio.NC'], matching: [] },
    biorxiv: ['neuroscience', 'animal behavior and cognition'],
    medrxiv: ['neurology', 'psychiatry and clinical psychology'],
    keywords: list('human brain, memory, sleep, dream, emotion, decision-making, attention, consciousness, dopamine, psychedelic, depression, anxiety, ADHD, autism, stress, addiction, pain, aging, Alzheimer, learning, language, social behavior, exercise, music'),
    areas: [
      area('brain', 'How the brain works', 'how the brain senses, remembers, decides, sleeps and moves'),
      area('mind', 'Mind and behavior', 'emotion, thinking, habits, social life and behavior, in people or animals'),
      area('health', 'Brain health', 'disorders of the brain and mind, aging, and treatments'),
    ],
    topics: list('memory, learning, sleep, dreams, attention, decision making, emotion, stress, anxiety, depression, ADHD, autism, addiction, dopamine and reward, pain, consciousness, psychedelics, language, music, vision, hearing, touch, movement, social behavior, child development, aging, dementia, Parkinson’s disease, exercise, animal behavior, brain stimulation, brain imaging'),
  },
  {
    id: 'health', name: 'Medicine and health', about: 'New treatments, prevention, nutrition, and technology in medicine.', scope: 'medicine and health',
    arxiv: { all: [], matching: ['q-bio.QM', 'q-bio.TO', 'cs.LG', 'cs.CV', 'eess.IV'] },
    medrxiv: ['all'],
    keywords: list('randomized trial, randomised trial, vaccine, GLP-1, obesity, diabetes, cancer screening, blood test, heart disease, stroke, dementia, sleep, physical activity, nutrition, diet, microbiome, antibiotic resistance, wearable, clinical trial, longevity, gene therapy, medical imaging, clinical decision, mortality'),
    areas: [
      area('treatment', 'Treatments', 'treatments, medicines, vaccines and surgery, tested in people'),
      area('prevention', 'Prevention and daily life', 'causes, risks, food, movement, sleep and public health'),
      area('technology', 'Medical technology', 'tests, devices, imaging and AI in medicine'),
    ],
    topics: list('cancer, heart health, stroke, diabetes, obesity, nutrition, exercise, sleep, mental health, dementia, aging, vaccines, infections, antibiotic resistance, gut microbiome, women’s health, pregnancy, child health, pain, surgery, gene therapy, new medicines, blood tests, medical imaging, wearables, AI in medicine, public health, air pollution, long COVID, rare diseases'),
  },
  {
    id: 'biology', name: 'Genetics and biotechnology', about: 'DNA, gene editing, cells, evolution and engineered life.', scope: 'genetics and biotechnology',
    arxiv: { all: ['q-bio.GN', 'q-bio.BM'], matching: [] },
    biorxiv: ['genetics', 'genomics', 'synthetic biology', 'bioengineering', 'evolutionary biology', 'molecular biology'],
    keywords: list('CRISPR, gene editing, base editing, ancient DNA, protein design, protein language model, stem cell, organoid, aging, lifespan, cell therapy, mRNA, synthetic biology, gene drive, microbiome, bacteriophage, epigenetic, single-cell atlas, de novo gene, regeneration, biosensor'),
    areas: [
      area('genes', 'Genes and evolution', 'what genes do, how they change, and how life evolved'),
      area('engineering', 'Engineered life', 'gene editing, designed proteins, synthetic biology and lab-grown tissue'),
      area('health', 'Biology of health', 'cells and molecules behind disease, aging and new therapies'),
    ],
    topics: list('gene editing, DNA sequencing, ancient DNA, evolution, inheritance, epigenetics, proteins, protein design, AI for biology, stem cells, organoids, regeneration, aging, cancer biology, immune system, viruses, bacteria, microbiome, vaccines, RNA, synthetic biology, lab-grown food, plants, animals, human origins, biosensors, drug discovery, single cells'),
  },
  {
    id: 'climate', name: 'Climate and environment', about: 'Climate change, extreme weather, oceans, wildlife and pollution.', scope: 'climate and the environment',
    arxiv: { all: ['physics.ao-ph'], matching: ['physics.geo-ph', 'physics.soc-ph', 'cs.LG', 'econ.GN', 'stat.AP'] },
    biorxiv: ['ecology'],
    keywords: list('climate change, global warming, heatwave, extreme weather, drought, flood, wildfire, sea level, coral, biodiversity, deforestation, carbon capture, carbon dioxide removal, methane, geoengineering, microplastic, extinction, rewilding, pollinator, invasive species, weather forecast, net zero'),
    areas: [
      area('climate', 'Climate and weather', 'how the climate and the weather change, and how we predict them'),
      area('nature', 'Nature and wildlife', 'ecosystems, oceans, forests, animals and plants under change'),
      area('solutions', 'Solutions', 'what reduces the harm: cutting emissions, removing carbon, adapting and protecting nature'),
    ],
    topics: list('warming, heatwaves, storms, floods, drought, wildfires, sea level, ice, oceans, coral reefs, forests, biodiversity, extinction, insects, birds, marine life, invasive species, farming, soil, water, plastic, air pollution, methane, carbon removal, geoengineering, weather forecasting, AI for climate, cities, policy, conservation'),
  },
  {
    id: 'space', name: 'Space and astronomy', about: 'Planets, stars, black holes, telescopes and space missions.', scope: 'space and astronomy',
    arxiv: { all: ['astro-ph.EP'], matching: ['astro-ph.CO', 'astro-ph.GA', 'astro-ph.HE', 'astro-ph.SR', 'astro-ph.IM', 'gr-qc', 'physics.space-ph'] },
    keywords: list('exoplanet, biosignature, habitable, James Webb, JWST, black hole, gravitational wave, dark matter, dark energy, Hubble tension, fast radio burst, supernova, neutron star, Mars, lunar, asteroid, comet, interstellar object, Euclid, Rubin Observatory, first galaxies, SETI'),
    areas: [
      area('planets', 'Planets and life', 'planets, moons, asteroids, comets and the search for life'),
      area('stars', 'Stars and black holes', 'stars, explosions, neutron stars, black holes and galaxies'),
      area('universe', 'The universe', 'how the universe began and grows, dark matter, dark energy, and the tools and missions that study space'),
    ],
    topics: list('exoplanets, search for life, Mars, the Moon, asteroids, comets, interstellar objects, icy moons, gas giants, the Sun, space weather, star birth, supernovae, neutron stars, black holes, gravitational waves, radio bursts, the Milky Way, early galaxies, dark matter, dark energy, expansion of the universe, Webb telescope, new telescopes, satellites, space debris, space missions, AI in astronomy'),
  },
  {
    id: 'physics', name: 'Physics and quantum technology', about: 'Quantum computers, new materials, lasers and big questions in physics.', scope: 'physics and quantum technology',
    arxiv: { all: [], matching: ['quant-ph', 'cond-mat.supr-con', 'cond-mat.mtrl-sci', 'cond-mat.mes-hall', 'cond-mat.str-el', 'cond-mat.quant-gas', 'physics.optics', 'physics.app-ph', 'physics.atom-ph', 'physics.pop-ph', 'hep-ex', 'hep-ph'] },
    keywords: list('quantum computer, quantum processor, quantum error correction, logical qubit, quantum advantage, quantum sensor, quantum network, quantum memory, superconductivity, room temperature, time crystal, topological, metamaterial, optical clock, entanglement, antimatter, Higgs, neutrino, muon, fusion, quantum gravity, levitated'),
    areas: [
      area('quantum', 'Quantum technology', 'quantum computers, networks, sensors and the ideas behind them'),
      area('matter', 'Materials and light', 'new materials, superconductors, lasers and strange states of matter'),
      area('fundamental', 'Big questions', 'particles, gravity, time and tests of the laws of physics'),
    ],
    topics: list('quantum computers, error correction, quantum algorithms, quantum networks, quantum sensors, entanglement, superconductors, 2D materials, metamaterials, time crystals, magnets, lasers, light, optical clocks, chips, nanotechnology, fusion, particles, neutrinos, antimatter, gravity, dark matter searches, time, thermodynamics, fluids, sound, everyday physics, AI for physics'),
  },
  {
    id: 'energy', name: 'Energy and materials', about: 'Batteries, solar power, hydrogen, fusion and the power grid.', scope: 'energy technology and materials',
    arxiv: { all: [], matching: ['cond-mat.mtrl-sci', 'physics.app-ph', 'physics.chem-ph', 'physics.plasm-ph', 'eess.SY', 'cs.LG', 'econ.GN', 'physics.soc-ph'] },
    keywords: list('battery, batteries, solid-state electrolyte, lithium, sodium-ion, perovskite, solar cell, photovoltaic, hydrogen, electrolysis, fuel cell, catalyst, tokamak, stellarator, fusion energy, nuclear reactor, wind power, power grid, energy storage, thermoelectric, heat pump, electric vehicle, data center energy, materials discovery'),
    areas: [
      area('storage', 'Batteries and storage', 'batteries, hydrogen and other ways to store energy'),
      area('power', 'Making power', 'solar, wind, nuclear, fusion and other ways to make electricity or heat'),
      area('systems', 'Grid, use and materials', 'the grid, electric cars, efficiency, energy costs, and new materials for energy'),
    ],
    topics: list('lithium batteries, solid-state batteries, sodium batteries, recycling, fast charging, solar cells, perovskites, wind power, hydrogen, fuel cells, catalysts, fusion, nuclear power, geothermal, heat, thermoelectrics, power grid, energy storage, electric cars, data centers, buildings, energy prices, carbon capture, new materials, AI for materials, chips and electronics'),
  },
  {
    id: 'economics', name: 'Economics and finance', about: 'Jobs, money, markets, inequality and how people choose.', scope: 'economics and finance',
    arxiv: { all: ['econ.GN', 'q-fin.GN', 'q-fin.EC'], matching: ['econ.TH', 'econ.EM', 'q-fin.ST', 'q-fin.TR', 'q-fin.PM', 'q-fin.RM', 'physics.soc-ph', 'cs.CY', 'cs.GT'] },
    keywords: list('labor market, wages, productivity, inequality, inflation, housing, tariff, trade policy, monetary policy, stock market, cryptocurrency, stablecoin, bubble, investor, consumer behavior, behavioral, remote work, generative AI, automation, education, migration, tax, poverty, field experiment'),
    areas: [
      area('work', 'Work and technology', 'jobs, wages, productivity and what technology does to them'),
      area('money', 'Money and markets', 'prices, banks, investing, markets and crypto'),
      area('society', 'People and society', 'choices, inequality, housing, education, trade and policy'),
    ],
    topics: list('jobs, wages, AI at work, productivity, remote work, inflation, interest rates, stock markets, investing, crypto, banks, bubbles, housing, inequality, poverty, taxes, trade, tariffs, education, migration, health economics, climate economics, energy prices, consumer behavior, behavioral economics, companies, competition, game theory, gender, developing countries'),
  },
]

export const FIELDS = PRESETS.map((f) => ({ rubric: rubricOf(f), ...f }))
/** The field of everyone who joined before people could choose. */
export const FIRST_FIELD = FIELDS[0]

/** The person's field. `null` in the settings means the first one. */
export const fieldOf = (settings) =>
  settings.field?.id === OWN_FIELD ? settings.field : (FIELDS.find((f) => f.id === settings.field?.id) ?? FIRST_FIELD)

/** Ratings belong to a field, so a new field starts fresh. An own field gets a new key each time it is described. */
export const fieldKey = (field) => field.key ?? field.id

/** For database filters. Ratings from before this feature have no field. */
export const ratedIn = (field) => (fieldKey(field) === FIRST_FIELD.id ? { $in: [FIRST_FIELD.id, null] } : fieldKey(field))

/** Turn the AI's answer for an own field into the same shape as the others. */
export function ownField(description, plan) {
  const field = {
    id: OWN_FIELD, key: `${OWN_FIELD}-${Date.now().toString(36)}`, description, name: plan.name, scope: plan.scope, thin: plan.thin, about: description,
    arxiv: plan.arxiv, biorxiv: plan.biorxiv, medrxiv: plan.medrxiv, keywords: plan.keywords, areas: plan.areas, topics: plan.topics,
  }
  return { ...field, rubric: rubricOf(field) }
}

export const sourcesOf = (field) => [
  ...(field.arxiv.all.length || field.arxiv.matching.length ? ['arxiv'] : []), 'huggingface',
  ...['biorxiv', 'medrxiv'].filter((source) => field[source]?.length),
]

/** What Python needs to look for papers in one source. */
export function searchIn(field, source, keywords) {
  if (source === 'arxiv') return { keywords, ...field.arxiv }
  return { keywords: field.preprintWords ?? keywords, categories: field[source] ?? [] }
}

/** The part of the field a rating names, as the app shows it: `shape` 0, 1 or 2 is how its dot looks. */
export function partOf(field, id) {
  const shape = field.areas.findIndex((a) => a.id === id)
  return shape < 0 ? null : { name: field.areas[shape].name, shape }
}
