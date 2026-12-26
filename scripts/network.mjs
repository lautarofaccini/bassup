const about = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;

/** Adam, with as many layers as needed. The last one is a probability. */
export function createNetwork(sizes) {
  const slots = (length, value) => ({
    value: Float32Array.from({ length }, value),
    slope: new Float32Array(length),
    mean: new Float32Array(length),
    square: new Float32Array(length),
  });
  const layers = sizes.slice(1).map((outputs, i) => ({
    inputs: sizes[i],
    outputs,
    weights: slots(outputs * sizes[i], () => about() / Math.sqrt(sizes[i])),
    biases: slots(outputs, () => 0),
  }));
  const values = sizes.map((size) => new Float32Array(size));
  const errors = sizes.map((size) => new Float32Array(size));
  let steps = 0;
  return {
    layers,
    ask(inputs) {
      values[0].set(inputs);
      layers.forEach(({ inputs: count, outputs, weights, biases }, k) => {
        for (let j = 0; j < outputs; j++) {
          let sum = biases.value[j];
          for (let i = 0; i < count; i++) sum += weights.value[j * count + i] * values[k][i];
          const isLast = k === layers.length - 1;
          values[k + 1][j] = isLast ? 1 / (1 + Math.exp(-sum)) : sum > 0 ? sum : 0.01 * sum;
        }
      });
      return values.at(-1)[0];
    },
    blame(error) {
      errors.at(-1)[0] = error;
      for (let k = layers.length - 1; k >= 0; k--) {
        const { inputs: count, outputs, weights, biases } = layers[k];
        errors[k].fill(0);
        for (let j = 0; j < outputs; j++) {
          const mine = errors[k + 1][j];
          biases.slope[j] += mine;
          for (let i = 0; i < count; i++) {
            weights.slope[j * count + i] += mine * values[k][i];
            errors[k][i] += mine * weights.value[j * count + i];
          }
        }
        if (k > 0)
          values[k].forEach((x, i) => {
            if (x < 0) errors[k][i] *= 0.01;
          });
      }
    },
    learn(rate, count) {
      steps++;
      const [first, second] = [1 - 0.9 ** steps, 1 - 0.999 ** steps];
      for (const each of layers.flatMap(({ weights, biases }) => [weights, biases])) {
        for (let i = 0; i < each.value.length; i++) {
          const slope = each.slope[i] / count;
          each.mean[i] = 0.9 * each.mean[i] + 0.1 * slope;
          each.square[i] = 0.999 * each.square[i] + 0.001 * slope * slope;
          each.value[i] -=
            (rate * each.mean[i]) / first / (Math.sqrt(each.square[i] / second) + 1e-8);
          each.slope[i] = 0;
        }
      }
    },
  };
}

const short = (x) => Number(x.toFixed(3));
/** As `HearingModel`. */
export const modelOf = ({ layers }) => ({
  layers: layers.map(({ inputs, outputs, weights, biases }) => ({
    weights: Array.from({ length: outputs }, (_, j) =>
      Array.from(weights.value.subarray(j * inputs, (j + 1) * inputs), short),
    ),
    biases: Array.from(biases.value, short),
  })),
});
