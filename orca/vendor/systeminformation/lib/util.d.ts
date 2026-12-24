/** Runs a PowerShell command and gives what it printed; '' when it failed. Uses the session `powerShellStart` opened, when there is one. */
export function powerShell(command: string): Promise<string>
