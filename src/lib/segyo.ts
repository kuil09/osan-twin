export type SegyoInputs = {
  households: number;
  peoplePerHousehold: number;
  classSize: number;
};

export type SegyoResult = {
  population: number;
  elementary: number;
  middle: number;
  high: number;
  totalStudents: number;
  classes: { elementary: number; middle: number; high: number };
  schools: { elementary: number; middle: number; high: number };
};

const SHARE_0_9 = 7.0;
const SHARE_10_19 = 10.69;

export function schoolAgeShares() {
  const perYear09 = SHARE_0_9 / 100 / 10;
  const perYear1019 = SHARE_10_19 / 100 / 10;
  return {
    elementary: 4 * perYear09 + 2 * perYear1019,
    middle: 3 * perYear1019,
    high: 3 * perYear1019,
  };
}

export function recomputeSegyo(input: SegyoInputs, classesPerSchool = 30): SegyoResult {
  const shares = schoolAgeShares();
  const population = input.households * input.peoplePerHousehold;
  const elementary = Math.round(population * shares.elementary);
  const middle = Math.round(population * shares.middle);
  const high = Math.round(population * shares.high);
  const classSize = Math.max(1, input.classSize);
  const classes = {
    elementary: Math.round(elementary / classSize),
    middle: Math.round(middle / classSize),
    high: Math.round(high / classSize),
  };
  return {
    population: Math.round(population),
    elementary,
    middle,
    high,
    totalStudents: elementary + middle + high,
    classes,
    schools: {
      elementary: Math.round((classes.elementary / classesPerSchool) * 10) / 10,
      middle: Math.round((classes.middle / classesPerSchool) * 10) / 10,
      high: Math.round((classes.high / classesPerSchool) * 10) / 10,
    },
  };
}
