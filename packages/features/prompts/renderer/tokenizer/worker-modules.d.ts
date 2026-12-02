declare module '*?worker&inline' {
  const WorkerConstructor: { new (): unknown };
  export default WorkerConstructor;
}
