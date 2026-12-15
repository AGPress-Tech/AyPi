import { execFile } from "child_process";
import { promisify } from "util";
const exec = promisify(execFile);

/** HEAD and its complete ancestry, including merged commits; never fetch or write. */
export async function readAypiCommits(repository: string) {
    const run = async (args: string[]) => (await exec("git", ["-C", repository, ...args], { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 30000 })).stdout;
    if ((await run(["rev-parse", "--is-shallow-repository"])).trim() === "true") throw Error("Repository Git parziale: serve lo storico completo per importare dall'origine.");
    const output = await run(["log", "HEAD", "--reverse", "--topo-order", "--format=%H%x00%cI%x00%an%x00%B%x00"]);
    const parts = output.split("\0"), commits: any[] = [];
    for (let i=0;i+3<parts.length;i+=4) commits.push({ hash:parts[i].trim(), date:parts[i+1], author:parts[i+2], message:parts[i+3].trim() });
    return commits;
}
