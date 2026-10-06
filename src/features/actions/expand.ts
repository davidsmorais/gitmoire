export interface ActionVariables {
  repo: string;
  branch: string;
  sha: string;
  file?: string | null;
}

const TOKEN = /\{(repo|branch|sha|file)\}/g;

export function expandActionArgs(args: string[], vars: ActionVariables): string[] {
  return args.map((arg) =>
    arg.replace(TOKEN, (_match, name: string) => {
      switch (name) {
        case 'repo':
          return vars.repo;
        case 'branch':
          return vars.branch;
        case 'sha':
          return vars.sha;
        case 'file':
          return vars.file ?? '';
        default:
          return _match;
      }
    }),
  );
}
