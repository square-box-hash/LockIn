// JEE Main + Advanced syllabus, three levels: Subject -> Chapter -> Micro-topic.
// Weightage is an editorial 1-3 score (3 = high-yield, appears almost every
// year), used by the Opportunities quadrant. It is a planning aid, not an
// official NTA figure.

export type SubjectName = 'Physics' | 'Chemistry' | 'Mathematics';

export interface SeedChapter {
  name: string;
  /** 1 = low, 2 = medium, 3 = high yield. */
  weightage: 1 | 2 | 3;
  topics: string[];
}

export interface SeedSubject {
  subject: SubjectName;
  chapters: SeedChapter[];
}

export const SYLLABUS: SeedSubject[] = [
  {
    subject: 'Physics',
    chapters: [
      {
        name: 'Units, Dimensions & Error Analysis',
        weightage: 2,
        topics: [
          'SI units and dimensional formulae',
          'Dimensional analysis and its limits',
          'Errors, significant figures and least count',
        ],
      },
      {
        name: 'Kinematics',
        weightage: 2,
        topics: [
          'Motion in a straight line',
          'Relative velocity',
          'Projectile motion',
          'River-boat and rain-man problems',
        ],
      },
      {
        name: 'Laws of Motion & Friction',
        weightage: 2,
        topics: [
          "Newton's laws and free-body diagrams",
          'Pulley and constraint relations',
          'Friction: static, kinetic and rolling',
          'Pseudo forces and non-inertial frames',
        ],
      },
      {
        name: 'Work, Energy & Power',
        weightage: 2,
        topics: [
          'Work-energy theorem',
          'Conservative forces and potential energy',
          'Power and efficiency',
          'Collisions: elastic and inelastic',
        ],
      },
      {
        name: 'Rotational Motion',
        weightage: 3,
        topics: [
          'Moment of inertia and theorems',
          'Torque and angular momentum conservation',
          'Rolling without slipping',
          'Rigid-body equilibrium',
        ],
      },
      {
        name: 'Gravitation',
        weightage: 2,
        topics: [
          "Newton's law of gravitation and field",
          'Gravitational potential and energy',
          'Satellite motion and escape velocity',
          "Kepler's laws",
        ],
      },
      {
        name: 'Simple Harmonic Motion',
        weightage: 3,
        topics: [
          'SHM equation, velocity and energy',
          'Spring-mass systems and pendulums',
          'Superposition of SHMs',
          'Damped and forced oscillations',
        ],
      },
      {
        name: 'Waves & Sound',
        weightage: 2,
        topics: [
          'Wave equation and superposition',
          'Standing waves and resonance',
          'Beats and Doppler effect',
          'Organ pipes and string vibration',
        ],
      },
      {
        name: 'Fluid Mechanics',
        weightage: 2,
        topics: [
          "Pressure, Pascal's law and manometry",
          'Buoyancy and Archimedes principle',
          'Bernoulli equation and continuity',
          'Viscosity and surface tension',
        ],
      },
      {
        name: 'Thermal Physics & Kinetic Theory',
        weightage: 2,
        topics: [
          'Thermal expansion and calorimetry',
          'Kinetic theory and gas laws',
          'Thermodynamic processes and cycles',
          'Heat engines, efficiency and refrigerators',
          'Conduction, convection and radiation',
        ],
      },
      {
        name: 'Electrostatics',
        weightage: 3,
        topics: [
          "Coulomb's law and electric field",
          "Gauss's law and its applications",
          'Potential and equipotential surfaces',
          'Capacitors and energy storage',
          'Dielectrics and conductor shielding',
        ],
      },
      {
        name: 'Current Electricity',
        weightage: 3,
        topics: [
          'Ohm law, resistivity and drift velocity',
          "Kirchhoff's laws and networks",
          'Wheatstone bridge and potentiometer',
          'Cells, EMF, internal resistance and RC circuits',
        ],
      },
      {
        name: 'Magnetic Effects of Current',
        weightage: 3,
        topics: [
          'Biot-Savart and Ampere circuital law',
          'Force on moving charge and current-carrying wire',
          'Moving coil galvanometer and conversions',
          'Magnetic materials and earth magnetism',
        ],
      },
      {
        name: 'Electromagnetic Induction & AC',
        weightage: 3,
        topics: [
          'Faraday and Lenz laws',
          'Self and mutual inductance',
          'AC circuits, impedance and resonance',
          'Transformers and power factor',
        ],
      },
      {
        name: 'Optics',
        weightage: 3,
        topics: [
          'Reflection and spherical mirrors',
          'Refraction, lenses and prism',
          'Total internal reflection and optical fibres',
          'Interference and Young double slit',
          'Diffraction and polarisation',
          'Optical instruments',
        ],
      },
      {
        name: 'Modern Physics',
        weightage: 3,
        topics: [
          'Photoelectric effect and photon',
          'Bohr model and atomic spectra',
          'X-rays and Moseley law',
          'Nucleus, binding energy and radioactivity',
          'de Broglie waves and matter waves',
        ],
      },
      {
        name: 'Semiconductors & Devices',
        weightage: 2,
        topics: [
          'Intrinsic and extrinsic semiconductors',
          'PN junction and diode characteristics',
          'Rectifiers, Zener and special diodes',
          'Transistors and logic gates',
        ],
      },
      {
        name: 'Experimental Physics',
        weightage: 2,
        topics: [
          'Vernier callipers and screw gauge',
          'Standard experiments: meter bridge, potentiometer, lenses',
          'Error propagation in experiments',
        ],
      },
    ],
  },
  {
    subject: 'Chemistry',
    chapters: [
      {
        name: 'Some Basic Concepts of Chemistry',
        weightage: 3,
        topics: [
          'Mole concept and Avogadro number',
          'Stoichiometry and limiting reagent',
          'Concentration terms: molarity, molality, normality',
          'Equivalent concept and titrations',
        ],
      },
      {
        name: 'Atomic Structure',
        weightage: 3,
        topics: [
          'Quantum numbers and orbital shapes',
          'Electronic configuration and Aufbau rules',
          'Bohr model, spectra and Rydberg',
          'Dual nature and de Broglie wavelength',
        ],
      },
      {
        name: 'Chemical Bonding & Molecular Structure',
        weightage: 3,
        topics: [
          'VSEPR theory and molecular geometry',
          'Hybridisation and bond angles',
          'Molecular orbital theory and bond order',
          'Resonance, dipole moment and formal charge',
          'Hydrogen bonding and intermolecular forces',
        ],
      },
      {
        name: 'States of Matter',
        weightage: 1,
        topics: [
          'Ideal gas equation and gas laws',
          'Kinetic molecular theory',
          'Real gases and van der Waals equation',
          'Graham law and diffusion',
        ],
      },
      {
        name: 'Thermodynamics & Thermochemistry',
        weightage: 3,
        topics: [
          'First law, work and enthalpy',
          "Hess's law and enthalpy of formation",
          'Entropy and second law',
          'Gibbs free energy and spontaneity',
        ],
      },
      {
        name: 'Chemical Equilibrium',
        weightage: 3,
        topics: [
          'Law of mass action, Kp and Kc',
          'Le Chatelier principle',
          'Degree of dissociation and equilibrium shifts',
        ],
      },
      {
        name: 'Ionic Equilibrium',
        weightage: 3,
        topics: [
          'Acids, bases, pH and pOH',
          'Buffers and Henderson equation',
          'Salt hydrolysis',
          'Solubility product and common ion effect',
        ],
      },
      {
        name: 'Solutions & Colligative Properties',
        weightage: 2,
        topics: [
          "Raoult's law and ideal solutions",
          'Elevation of boiling point and depression of freezing point',
          'Osmotic pressure',
          "van't Hoff factor and abnormal molar mass",
        ],
      },
      {
        name: 'Electrochemistry',
        weightage: 3,
        topics: [
          'Conductance and Kohlrausch law',
          'Galvanic cells and standard EMF',
          'Nernst equation and equilibrium constant',
          'Electrolysis and Faraday laws',
          'Batteries, fuel cells and corrosion',
        ],
      },
      {
        name: 'Chemical Kinetics',
        weightage: 3,
        topics: [
          'Rate law, order and molecularity',
          'Integrated rate equations and half-life',
          'Arrhenius equation and activation energy',
          'Collision theory and catalysis',
        ],
      },
      {
        name: 'Solid State',
        weightage: 1,
        topics: ['Unit cells and packing efficiency', 'Density calculation and crystal defects'],
      },
      {
        name: 'Surface Chemistry',
        weightage: 1,
        topics: ['Adsorption and isotherms', 'Colloids, Tyndall effect and coagulation'],
      },
      {
        name: 'Periodic Table & Periodicity',
        weightage: 3,
        topics: [
          'Modern periodic law and anomalies',
          'Atomic and ionic radii trends',
          'Ionisation enthalpy, electron gain enthalpy, electronegativity',
        ],
      },
      {
        name: 's-Block Elements & Hydrogen',
        weightage: 2,
        topics: [
          'Alkali and alkaline earth trends',
          'Hydrogen, hydrides and hydrogen peroxide',
          'Important compounds of Na, Ca and Mg',
        ],
      },
      {
        name: 'p-Block Elements',
        weightage: 3,
        topics: [
          'Group 13 and 14: trends and compounds',
          'Group 15 and 16: oxides, oxyacids and hydrides',
          'Group 17 and 18: interhalogens and noble gases',
          'Anomalous behaviour and inert pair effect',
        ],
      },
      {
        name: 'd- and f-Block Elements',
        weightage: 3,
        topics: [
          'Transition element trends and oxidation states',
          'KMnO4 and K2Cr2O7 chemistry',
          'Lanthanoid and actinoid contraction',
        ],
      },
      {
        name: 'Coordination Compounds',
        weightage: 3,
        topics: [
          'Nomenclature and isomerism',
          'Valence bond theory and hybridisation',
          'Crystal field theory and splitting',
          'Magnetic moment, colour and applications',
        ],
      },
      {
        name: 'Metallurgy',
        weightage: 2,
        topics: [
          'Concentration of ores',
          'Reduction methods and thermodynamic principles',
          'Refining and purification',
        ],
      },
      {
        name: 'Qualitative Inorganic Analysis',
        weightage: 2,
        topics: ['Cation group analysis', 'Anion analysis', 'Salt analysis practical reasoning'],
      },
      {
        name: 'General Organic Chemistry',
        weightage: 3,
        topics: [
          'Hybridisation and shapes in organic molecules',
          'Inductive, resonance and hyperconjugation effects',
          'Acidity and basicity comparisons',
          'Reaction intermediates and stability',
        ],
      },
      {
        name: 'Isomerism & Stereochemistry',
        weightage: 3,
        topics: [
          'Structural isomerism',
          'Geometrical isomerism and E-Z naming',
          'Optical isomerism, chirality and R-S',
        ],
      },
      {
        name: 'Hydrocarbons',
        weightage: 3,
        topics: [
          'Alkanes and free-radical halogenation',
          'Alkenes: electrophilic addition and Markovnikov',
          'Peroxide effect and ozonolysis',
          'Alkynes and acidity of terminal alkynes',
          'Aromaticity and electrophilic aromatic substitution',
        ],
      },
      {
        name: 'Haloalkanes & Haloarenes',
        weightage: 2,
        topics: ['SN1 and SN2 mechanisms', 'Elimination and Saytzeff rule', 'Reactivity of aryl halides'],
      },
      {
        name: 'Alcohols, Phenols & Ethers',
        weightage: 3,
        topics: [
          'Preparation and properties of alcohols',
          'Oxidation and dehydration reactions',
          'Phenol: acidity and characteristic reactions',
          'Ethers and Williamson synthesis',
        ],
      },
      {
        name: 'Aldehydes, Ketones & Carboxylic Acids',
        weightage: 3,
        topics: [
          'Nucleophilic addition reactions',
          'Aldol, Cannizzaro and Clemmensen reactions',
          'Haloform and HVZ reactions',
          'Carboxylic acids and their derivatives',
        ],
      },
      {
        name: 'Amines & Diazonium Salts',
        weightage: 2,
        topics: ['Basicity and preparation of amines', 'Hofmann and carbylamine reactions', 'Diazonium salt reactions and coupling'],
      },
      {
        name: 'Biomolecules & Polymers',
        weightage: 2,
        topics: ['Carbohydrates and their classification', 'Amino acids, peptides and proteins', 'Nucleic acids', 'Polymers and classification'],
      },
      {
        name: 'Practical Organic Chemistry',
        weightage: 2,
        topics: ['Detection of functional groups', 'Purification and qualitative tests'],
      },
    ],
  },
  {
    subject: 'Mathematics',
    chapters: [
      {
        name: 'Sets, Relations & Functions',
        weightage: 2,
        topics: ['Set operations and Venn diagrams', 'Types of relations and equivalence', 'Domain, range and graphs', 'Composition and inverse functions'],
      },
      {
        name: 'Complex Numbers',
        weightage: 3,
        topics: [
          'Algebra, modulus and argument',
          'Locus and rotation problems',
          'Cube roots of unity and De Moivre',
        ],
      },
      {
        name: 'Quadratic Equations',
        weightage: 3,
        topics: [
          'Nature of roots and discriminant',
          'Relation between roots and coefficients',
          'Common roots and sign of quadratic',
          'Range of quadratic expressions',
        ],
      },
      {
        name: 'Sequences & Series',
        weightage: 3,
        topics: [
          'Arithmetic and geometric progressions',
          'Harmonic progression and means',
          'AM-GM-HM inequalities',
          'Summation techniques and telescoping',
        ],
      },
      {
        name: 'Permutations & Combinations',
        weightage: 2,
        topics: ['Fundamental principle and arrangements', 'Circular and restricted permutations', 'Distribution and grouping', 'Multinomial theorem'],
      },
      {
        name: 'Binomial Theorem',
        weightage: 3,
        topics: [
          'General term and coefficient extraction',
          'Greatest term and middle term',
          'Series summation using binomials',
        ],
      },
      {
        name: 'Matrices & Determinants',
        weightage: 3,
        topics: [
          'Matrix operations and inverse',
          'Properties of determinants',
          'System of equations and Cramer rule',
          'Rank and consistency',
        ],
      },
      {
        name: 'Straight Lines',
        weightage: 3,
        topics: ['Forms of a line', 'Angle between lines and distances', 'Family of lines and concurrency', 'Locus problems'],
      },
      {
        name: 'Circles',
        weightage: 2,
        topics: ['Equation, tangents and normals', 'Radical axis and family of circles', 'Chord of contact and orthogonality'],
      },
      {
        name: 'Conic Sections',
        weightage: 3,
        topics: ['Parabola', 'Ellipse', 'Hyperbola', 'Tangents, normals and director circle'],
      },
      {
        name: 'Trigonometry',
        weightage: 2,
        topics: [
          'Identities and conditional identities',
          'Sum-product transformations',
          'Trigonometric equations',
          'Inverse trigonometric functions',
        ],
      },
      {
        name: 'Limits, Continuity & Differentiability',
        weightage: 3,
        topics: [
          'Standard limits and indeterminate forms',
          "L'Hopital rule and series expansions",
          'Continuity and types of discontinuity',
          'Differentiability, Rolle and LMVT',
        ],
      },
      {
        name: 'Differentiation & Application of Derivatives',
        weightage: 3,
        topics: [
          'Chain, product, implicit and parametric differentiation',
          'Tangents and normals',
          'Monotonicity',
          'Maxima, minima and optimisation',
        ],
      },
      {
        name: 'Indefinite Integration',
        weightage: 3,
        topics: ['Standard forms and substitution', 'Integration by parts', 'Partial fractions', 'Trigonometric integrals'],
      },
      {
        name: 'Definite Integration & Area',
        weightage: 3,
        topics: [
          'Properties of definite integrals',
          'Periodic and symmetric limits',
          'Area under curves',
          'Leibnitz rule and differentiation under integral',
        ],
      },
      {
        name: 'Differential Equations',
        weightage: 2,
        topics: ['Variable separable form', 'Homogeneous and linear equations', 'Applications and growth-decay models'],
      },
      {
        name: 'Vectors',
        weightage: 3,
        topics: ['Vector algebra and dot product', 'Cross product and scalar triple product', 'Geometric applications'],
      },
      {
        name: 'Three Dimensional Geometry',
        weightage: 3,
        topics: ['Direction cosines and equation of a line', 'Plane equations and families', 'Angle, distance and shortest distance', 'Coplanarity'],
      },
      {
        name: 'Probability',
        weightage: 3,
        topics: ['Classical probability and conditional probability', 'Bayes theorem', 'Binomial distribution', 'Random variables, mean and variance'],
      },
      {
        name: 'Statistics',
        weightage: 2,
        topics: ['Mean, median and mode', 'Variance and standard deviation'],
      },
    ],
  },
];
