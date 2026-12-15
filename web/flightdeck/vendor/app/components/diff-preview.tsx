import { useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  ChangedFile,
  EvidenceItem,
  RiskTier,
} from '@flightdeck/contracts';
import { Badge, MetricHint, humanize, num } from './ui';
import { highlight, hunkStart } from './highlight';

export type FileRisk = 'high' | 'medium' | 'low';
const SENSITIVE =
  /(^|\/)(payments?|billing|auth|security|secrets?|migrations?|\.github)(\/|$)/;

/** Per-file review risk: sensitive paths in high tiers or flagged paths are high. */
export function fileRisk(
  file: ChangedFile,
  tier: RiskTier,
  flagged: ReadonlySet<string> = new Set(),
): FileRisk {
  switch (file.riskTier) {
    case 'T0_trivial':
    case 'T1_low':
      return 'low';
    case 'T2_standard':
      return 'medium';
    case 'T3_high':
    case 'T4_critical':
      return 'high';
  }
  const lines = file.additions + file.deletions;
  const highTier = tier === 'T3_high' || tier === 'T4_critical';
  if (flagged.has(file.path) || (highTier && SENSITIVE.test(file.path)))
    return 'high';
  if (lines > 150 || SENSITIVE.test(file.path) || highTier) return 'medium';
  return 'low';
}
const riskTone: Record<FileRisk, string> = {
  high: 'red',
  medium: 'amber',
  low: 'green',
};

type TreeNode = {
  name: string;
  path: string;
  children: TreeNode[];
  file?: ChangedFile;
};
export function buildTree(files: ChangedFile[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', children: [] };
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    let node = root;
    const parts = file.path.split('/').filter(Boolean);
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join('/');
      let child = node.children.find((c) => c.name === part);
      if (!child) {
        child = { name: part, path, children: [] };
        node.children.push(child);
      }
      if (i === parts.length - 1) child.file = file;
      node = child;
    });
  }
  // Collapse single-child directory chains, e.g. src/payments/.
  const collapse = (n: TreeNode): TreeNode => {
    let node = n;
    while (!node.file && node.children.length === 1 && !node.children[0]!.file)
      node = {
        ...node.children[0]!,
        name: `${node.name}/${node.children[0]!.name}`,
      };
    return { ...node, children: node.children.map(collapse) };
  };
  return root.children.map(collapse);
}

function Tree({
  nodes,
  risk,
  selected,
  onSelect,
}: {
  nodes: TreeNode[];
  risk: (file: ChangedFile) => FileRisk;
  selected: string;
  onSelect: (path: string) => void;
}) {
  return (
    <ul role="group" className="file-tree-group">
      {nodes.map((node) => (
        <li
          key={node.path}
          role="treeitem"
          aria-selected={node.path === selected}
        >
          {node.file ? (
            <button
              type="button"
              className={`file-tree-file ${node.path === selected ? 'active' : ''}`}
              onClick={() => onSelect(node.path)}
            >
              <span className="code-path">{node.name}</span>
              <span className="diff-stat">
                <span className="diff-add">+{num(node.file.additions)}</span>{' '}
                <span className="diff-del">−{num(node.file.deletions)}</span>
              </span>
              <Badge tone={riskTone[risk(node.file)]}>
                {humanize(risk(node.file))} risk
              </Badge>
            </button>
          ) : (
            <>
              <span className="file-tree-dir code-path">{node.name}/</span>
              <Tree
                nodes={node.children}
                risk={risk}
                selected={selected}
                onSelect={onSelect}
              />
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function UnifiedDiff({ file }: { file: ChangedFile }) {
  if (!file.hunks?.length)
    return (
      <p className="muted small panel-body">
        No diff excerpt recorded for {file.path}. Open the PR to review all{' '}
        {num(file.additions + file.deletions)} changed lines.
      </p>
    );
  return (
    <div
      className="diff"
      aria-label={`Diff for ${file.path}`}
      role="region"
      tabIndex={0}
    >
      {file.hunks.map((hunk, h) => {
        const start = hunkStart(hunk.header);
        let oldLine = start.old;
        let newLine = start.new;
        return (
          <table className="diff-table" key={h}>
            <caption className="sr-only">
              {file.path} hunk {h + 1}
            </caption>
            <thead>
              <tr>
                <th scope="colgroup" colSpan={3} className="diff-hunk-header">
                  <code>{hunk.header}</code>
                </th>
              </tr>
            </thead>
            <tbody>
              {hunk.lines.map((line, i) => {
                const sign = line[0];
                const kind =
                  sign === '+' ? 'add' : sign === '-' ? 'del' : 'ctx';
                const numbers = [
                  kind === 'add' ? '' : oldLine++,
                  kind === 'del' ? '' : newLine++,
                ];
                return (
                  <tr key={i} className={`diff-line diff-${kind}-line`}>
                    <td className="diff-num">{numbers[0]}</td>
                    <td className="diff-num">{numbers[1]}</td>
                    <td className="diff-code">
                      <span
                        className="diff-sign"
                        aria-label={
                          kind === 'add'
                            ? 'added'
                            : kind === 'del'
                              ? 'removed'
                              : undefined
                        }
                      >
                        {sign === ' ' ? ' ' : sign === '-' ? '−' : '+'}
                      </span>
                      {highlight(line.slice(1)).map((t, j) =>
                        t.kind ? (
                          <span key={j} className={`tok-${t.kind}`}>
                            {t.text}
                          </span>
                        ) : (
                          t.text
                        ),
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        );
      })}
    </div>
  );
}

export function EvidenceChips({ items }: { items: EvidenceItem[] }) {
  if (!items.length)
    return <p className="small warning">No evidence submitted.</p>;
  return (
    <ul className="evidence-chips" aria-label="Evidence">
      {items.map((item, i) => {
        const verified =
          item.verified && (item.source === 'ledger' || item.source === 'ci');
        const label = `${humanize(item.kind)} · ${verified ? 'verified' : 'agent-reported'}`;
        return (
          <li key={`${item.kind}-${i}`}>
            {verified && item.ledgerSeq ? (
              <Link
                className="evidence-chip verified"
                to={`/ledger?q=${item.ledgerSeq}`}
                title={`Open ledger entry #${item.ledgerSeq}`}
              >
                ✓ {label} · #{num(item.ledgerSeq)}
              </Link>
            ) : (
              <span
                className={`evidence-chip ${verified ? 'verified' : 'claimed'}`}
              >
                {verified ? '✓' : '~'} {label}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function DiffPreview({
  files,
  tier,
  evidence,
  whereToLook = [],
}: {
  files: ChangedFile[];
  tier: RiskTier;
  evidence: EvidenceItem[];
  whereToLook?: ReadonlyArray<{ path: string }>;
}) {
  const flagged = new Set(whereToLook.map((w) => w.path));
  const risk = (file: ChangedFile) => fileRisk(file, tier, flagged);
  const order: Record<FileRisk, number> = { high: 0, medium: 1, low: 2 };
  const first = [...files].sort((a, b) => order[risk(a)] - order[risk(b)])[0];
  const [selected, setSelected] = useState(first?.path ?? '');
  const file = files.find((f) => f.path === selected) ?? first;
  const added = files.reduce((n, f) => n + f.additions, 0);
  const removed = files.reduce((n, f) => n + f.deletions, 0);
  if (!file)
    return <p className="muted small panel-body">This change has no files.</p>;
  return (
    <div className="diff-preview">
      <div className="diff-summary panel-body" data-presenter="diff-preview">
        <span>
          {num(files.length)} {files.length === 1 ? 'file' : 'files'} ·{' '}
          <span className="diff-add">+{num(added)}</span>{' '}
          <span className="diff-del">−{num(removed)}</span>
          <MetricHint
            label="file risk"
            text="Per-file risk tiers take precedence: T0/T1 are low, T2 medium, T3/T4 high. Without a tier, flagged or sensitive paths in T3/T4 changes are high; sensitive or >150-line files are medium; otherwise low."
          />
        </span>
        <EvidenceChips items={evidence} />
      </div>
      <div className="diff-layout">
        <nav aria-label="Changed files" className="file-tree">
          <ul
            role="tree"
            aria-label="Changed files tree"
            className="file-tree-root"
          >
            <li role="none">
              <Tree
                nodes={buildTree(files)}
                risk={risk}
                selected={file.path}
                onSelect={setSelected}
              />
            </li>
          </ul>
        </nav>
        <UnifiedDiff file={file} />
      </div>
    </div>
  );
}
