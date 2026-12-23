// Read by worklets.test.ts, never run: one call that would close the app on a phone, and two that are fine.
declare function useAnimatedStyle(update: () => object): object;
declare function scheduleOnRN(fn: () => void): void;

const plain = (n: number) => n;
const marked = (n: number) => {
  "worklet";
  return n;
};
const back = () => {};
export function useExample() {
  const style = useAnimatedStyle(() => ({ a: plain(1), b: marked(2) }));
  const other = useAnimatedStyle(() => {
    scheduleOnRN(back);
    return {};
  });
  return [style, other];
}
