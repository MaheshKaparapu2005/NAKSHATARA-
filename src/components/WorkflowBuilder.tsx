import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  GitBranch,
  LayoutGrid,
  Link2,
  Mail,
  Pause,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type {
  Application,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
} from '../../shared/types.ts';

interface WorkflowBuilderProps {
  workflows: Workflow[];
  applications: Application[];
  onChanged: () => void;
}

interface PaletteItem {
  type: WorkflowNode['type'];
  title: string;
  subtitle: string;
  defaultConfig: WorkflowNode['config'];
}

interface SimulationStep {
  nodeId: string;
  title: string;
  type: string;
  status: 'passed' | 'dispatched' | 'gated' | 'skipped';
  detail: string;
  emailPreview?: { to: string; subject: string; body: string };
}

const NODE_WIDTH = 224;
const NODE_HEIGHT = 96;

const NODE_THEME: Record<
  WorkflowNode['type'],
  { label: string; headerBg: string; accent: string; border: string; icon: React.ComponentType<{ className?: string }> }
> = {
  trigger: {
    label: 'Trigger',
    headerBg: 'bg-[#0095D9]',
    accent: '#0095D9',
    border: 'border-[#0095D9]/45',
    icon: Zap,
  },
  condition: {
    label: 'Condition Gate',
    headerBg: 'bg-[#D99B00]',
    accent: '#F5C018',
    border: 'border-[#F5C018]/60',
    icon: GitBranch,
  },
  stage_action: {
    label: 'Stage Action',
    headerBg: 'bg-[#0D6472]',
    accent: '#0D6472',
    border: 'border-[#0D6472]/45',
    icon: ShieldCheck,
  },
  email_dispatch: {
    label: 'Email Dispatch',
    headerBg: 'bg-[#39B54A]',
    accent: '#39B54A',
    border: 'border-[#39B54A]/45',
    icon: Mail,
  },
  delay: {
    label: 'SLA Wait',
    headerBg: 'bg-[#072D3C]',
    accent: '#072D3C',
    border: 'border-[#072D3C]/40',
    icon: Clock,
  },
};

const PALETTE: PaletteItem[] = [
  {
    type: 'trigger',
    title: 'Application Received',
    subtitle: 'When candidate submits profile',
    defaultConfig: {},
  },
  {
    type: 'trigger',
    title: 'Stage Changed',
    subtitle: 'On pipeline move event',
    defaultConfig: { stageTarget: 'shortlisted' },
  },
  {
    type: 'condition',
    title: 'Match Score Gate',
    subtitle: 'Deterministic threshold check',
    defaultConfig: { scoreThreshold: 75 },
  },
  {
    type: 'stage_action',
    title: 'Advance to Interview',
    subtitle: 'Update candidate stage',
    defaultConfig: { stageTarget: 'interview', requireApproval: false },
  },
  {
    type: 'stage_action',
    title: 'Manual Review Queue',
    subtitle: 'Require HR sign-off',
    defaultConfig: { stageTarget: 'eligibility_review', requireApproval: true },
  },
  {
    type: 'email_dispatch',
    title: 'Send Interview Invite',
    subtitle: 'Candidate email dispatch',
    defaultConfig: {
      recipient: 'candidate',
      emailTemplate: 'interview_invite',
      emailSubject: 'Interview Invitation — {{jobTitle}} at NISI',
      emailBody:
        'Hi {{candidateName}},\n\nYour profile aligned strongly ({{matchScore}}) for {{jobTitle}}. Our recruiting coordinator will share your interview calendar link shortly.\n\nRegards,\nNISI Talent Team',
      requireApproval: false,
    },
  },
  {
    type: 'email_dispatch',
    title: 'Stage Update Email',
    subtitle: 'Automated status notice',
    defaultConfig: {
      recipient: 'candidate',
      emailTemplate: 'stage_update_public',
      emailSubject: 'Update on your {{jobTitle}} application',
      emailBody:
        'Hi {{candidateName}},\n\nYour application for {{jobTitle}} has moved to stage: {{stage}}. Thank you for your interest in Nakshatra IT Solutions.\n\nWarm regards,\nNISI Recruitment',
      requireApproval: false,
    },
  },
  {
    type: 'email_dispatch',
    title: 'Notify Hiring Manager',
    subtitle: 'Internal team alert',
    defaultConfig: {
      recipient: 'hiring_manager',
      emailTemplate: 'manager_digest',
      emailSubject: 'Review Request: {{candidateName}} ({{matchScore}})',
      emailBody:
        'Candidate {{candidateName}} reached {{stage}} for {{jobTitle}} with deterministic match {{matchScore}}.',
      requireApproval: false,
    },
  },
  {
    type: 'delay',
    title: 'Wait 24 Hours',
    subtitle: 'SLA follow-up window',
    defaultConfig: { delayHours: 24 },
  },
];

const TEMPLATES: {
  name: string;
  description: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}[] = [
  {
    name: 'High-Match Fast-Track Pipeline',
    description: 'Auto-advances 80%+ rule matches to Interview and dispatches candidate + manager emails.',
    nodes: [
      { id: 't1', type: 'trigger', title: 'Application Received', subtitle: 'On new submission', x: 32, y: 120, config: {} },
      { id: 'c1', type: 'condition', title: 'Match Score ≥ 80%', subtitle: 'Deterministic rule gate', x: 292, y: 120, config: { scoreThreshold: 80 } },
      { id: 'a1', type: 'stage_action', title: 'Move to Interview', subtitle: 'Advance pipeline stage', x: 552, y: 60, config: { stageTarget: 'interview', requireApproval: false } },
      {
        id: 'e1',
        type: 'email_dispatch',
        title: 'Send Interview Invite',
        subtitle: 'To candidate',
        x: 812,
        y: 60,
        config: {
          recipient: 'candidate',
          emailTemplate: 'interview_invite',
          emailSubject: 'Interview Invitation — {{jobTitle}} at NISI',
          emailBody: 'Hi {{candidateName}},\n\nCongratulations! Your profile scored {{matchScore}} alignment for {{jobTitle}} and we would love to invite you to the next interview round.\n\nBest,\nNISI Talent Team',
          requireApproval: false,
        },
      },
      {
        id: 'e2',
        type: 'email_dispatch',
        title: 'Notify Hiring Manager',
        subtitle: 'Internal briefing',
        x: 552,
        y: 215,
        config: {
          recipient: 'hiring_manager',
          emailTemplate: 'manager_digest',
          emailSubject: 'High-Match Candidate: {{candidateName}} ({{matchScore}})',
          emailBody: 'Fast-track alert: {{candidateName}} cleared the 80% rule threshold for {{jobTitle}}.',
          requireApproval: false,
        },
      },
    ],
    edges: [
      { id: 'ed1', from: 't1', to: 'c1', label: 'Evaluate' },
      { id: 'ed2', from: 'c1', to: 'a1', label: 'Pass ≥80%' },
      { id: 'ed3', from: 'a1', to: 'e1', label: 'Dispatch' },
      { id: 'ed4', from: 'c1', to: 'e2', label: 'Alert' },
    ],
  },
  {
    name: 'Post-Interview Automated Email Loop',
    description: 'Waits 24 hours after stage transition, drafts candidate update, and pings HR lead.',
    nodes: [
      { id: 't2', type: 'trigger', title: 'Stage Changed', subtitle: 'Post-interview event', x: 32, y: 120, config: { stageTarget: 'assessment' } },
      { id: 'd2', type: 'delay', title: 'Wait 24 Hours', subtitle: 'SLA buffer window', x: 296, y: 120, config: { delayHours: 24 } },
      {
        id: 'e3',
        type: 'email_dispatch',
        title: 'Candidate Follow-Up',
        subtitle: 'Automated update email',
        x: 560,
        y: 120,
        config: {
          recipient: 'candidate',
          emailTemplate: 'stage_update_public',
          emailSubject: 'Thank you for interviewing — {{jobTitle}}',
          emailBody: 'Hi {{candidateName}},\n\nThank you for speaking with our team regarding {{jobTitle}}. Your application is currently in {{stage}} and we will follow up shortly.\n\nBest,\nNISI Recruitment',
          requireApproval: false,
        },
      },
    ],
    edges: [
      { id: 'ed5', from: 't2', to: 'd2' },
      { id: 'ed6', from: 'd2', to: 'e3' },
    ],
  },
  {
    name: 'Human-Gated Rejection Safeguard',
    description: 'Ensures every rejection communication pauses for mandatory HR sign-off before sending.',
    nodes: [
      { id: 't3', type: 'trigger', title: 'Stage Changed', subtitle: 'Review / rejection check', x: 32, y: 120, config: {} },
      { id: 'a3', type: 'stage_action', title: 'HR Compliance Gate', subtitle: 'Mandatory approval', x: 300, y: 120, config: { stageTarget: 'rejected', requireApproval: true } },
      {
        id: 'e4',
        type: 'email_dispatch',
        title: 'Draft Polite Notice',
        subtitle: 'Held for HR approval',
        x: 568,
        y: 120,
        config: {
          recipient: 'candidate',
          emailTemplate: 'rejection_notice',
          emailSubject: 'Update regarding {{jobTitle}} at NISI',
          emailBody: 'Hi {{candidateName}},\n\nThank you for applying for {{jobTitle}}. After careful review by our hiring panel, we are moving forward with other candidates at this stage.',
          requireApproval: true,
        },
      },
    ],
    edges: [
      { id: 'ed7', from: 't3', to: 'a3' },
      { id: 'ed8', from: 'a3', to: 'e4', label: 'After Sign-Off' },
    ],
  },
];

function buildLinearNodesFromWorkflow(wf: Workflow): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } {
  if (wf.nodes && wf.nodes.length > 0) {
    return { nodes: wf.nodes, edges: wf.edges || [] };
  }
  const nodes: WorkflowNode[] = [
    { id: `${wf.id}_t`, type: 'trigger', title: wf.trigger, subtitle: 'Event trigger', x: 32, y: 120, config: {} },
    { id: `${wf.id}_c`, type: 'condition', title: wf.condition, subtitle: 'Policy condition', x: 296, y: 120, config: { scoreThreshold: 70 } },
    {
      id: `${wf.id}_a`,
      type: 'email_dispatch',
      title: wf.action,
      subtitle: 'Automated action',
      x: 560,
      y: 120,
      config: {
        recipient: 'candidate',
        emailTemplate: 'stage_update_public',
        emailSubject: `Update on your {{jobTitle}} application`,
        emailBody: `Hi {{candidateName}},\n\nAutomated workflow "${wf.name}" processed your application for {{jobTitle}} (stage: {{stage}}).`,
        requireApproval: false,
      },
    },
  ];
  const edges: WorkflowEdge[] = [
    { id: `${wf.id}_e1`, from: nodes[0].id, to: nodes[1].id },
    { id: `${wf.id}_e2`, from: nodes[1].id, to: nodes[2].id },
  ];
  return { nodes, edges };
}

export const WorkflowBuilder: React.FC<WorkflowBuilderProps> = ({
  workflows,
  applications,
  onChanged,
}) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const initialTemplate = TEMPLATES[0];
  const [editingWorkflowId, setEditingWorkflowId] = useState<string | null>(null);
  const [workflowName, setWorkflowName] = useState(initialTemplate.name);
  const [workflowDesc, setWorkflowDesc] = useState(initialTemplate.description);
  const [nodes, setNodes] = useState<WorkflowNode[]>(initialTemplate.nodes);
  const [edges, setEdges] = useState<WorkflowEdge[]>(initialTemplate.edges);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(initialTemplate.nodes[0]?.id || null);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);

  // Drag state
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [dragNodeId, setDragNodeId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);

  // Simulation state
  const [simAppId, setSimAppId] = useState(applications[0]?.id || '');
  const [dispatchEmails, setDispatchEmails] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [simSteps, setSimSteps] = useState<SimulationStep[] | null>(null);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );

  const stepStatusMap = useMemo(() => {
    const map = new Map<string, SimulationStep['status']>();
    if (simSteps) {
      for (const s of simSteps) map.set(s.nodeId, s.status);
    }
    return map;
  }, [simSteps]);

  const loadWorkflowIntoCanvas = (wf: Workflow) => {
    const graph = buildLinearNodesFromWorkflow(wf);
    setEditingWorkflowId(wf.id);
    setWorkflowName(wf.name);
    setWorkflowDesc(wf.description);
    setNodes(graph.nodes);
    setEdges(graph.edges);
    setSelectedNodeId(graph.nodes[0]?.id || null);
    setConnectFromId(null);
    setSimSteps(null);
  };

  const loadTemplate = (tpl: (typeof TEMPLATES)[number]) => {
    setEditingWorkflowId(null);
    setWorkflowName(tpl.name);
    setWorkflowDesc(tpl.description);
    setNodes(tpl.nodes.map((n) => ({ ...n, config: { ...n.config } })));
    setEdges(tpl.edges.map((e) => ({ ...e })));
    setSelectedNodeId(tpl.nodes[0]?.id || null);
    setConnectFromId(null);
    setSimSteps(null);
    notify('Template loaded onto canvas', 'success', 'Drag blocks or click Run to test.');
  };

  const addNodeAt = (item: PaletteItem, x: number, y: number) => {
    const newNode: WorkflowNode = {
      id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type: item.type,
      title: item.title,
      subtitle: item.subtitle,
      x: Math.max(16, Math.round(x)),
      y: Math.max(16, Math.round(y)),
      config: { ...item.defaultConfig },
    };
    setNodes((prev) => {
      const next = [...prev, newNode];
      if (prev.length > 0 && selectedNodeId) {
        setEdges((ePrev) => [
          ...ePrev,
          { id: `ed_${Date.now()}`, from: selectedNodeId, to: newNode.id },
        ]);
      }
      return next;
    });
    setSelectedNodeId(newNode.id);
    setSimSteps(null);
  };

  const handleCanvasDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData('application/nisi-workflow-node');
    if (!raw || !canvasRef.current) return;
    try {
      const item = JSON.parse(raw) as PaletteItem;
      const rect = canvasRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left + canvasRef.current.scrollLeft - NODE_WIDTH / 2;
      const y = e.clientY - rect.top + canvasRef.current.scrollTop - 36;
      addNodeAt(item, x, y);
    } catch {
      // ignore invalid drop payload
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragNodeId || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const nextX = Math.max(12, Math.min(1180, e.clientX - rect.left + canvasRef.current.scrollLeft - dragOffset.x));
    const nextY = Math.max(12, Math.min(460, e.clientY - rect.top + canvasRef.current.scrollTop - dragOffset.y));
    setNodes((prev) => prev.map((n) => (n.id === dragNodeId ? { ...n, x: Math.round(nextX), y: Math.round(nextY) } : n)));
  };

  const handlePortClick = (nodeId: string, side: 'out' | 'in') => {
    if (side === 'out') {
      setConnectFromId((prev) => (prev === nodeId ? null : nodeId));
      return;
    }
    if (connectFromId && connectFromId !== nodeId) {
      const exists = edges.some((e) => e.from === connectFromId && e.to === nodeId);
      if (!exists) {
        setEdges((prev) => [...prev, { id: `ed_${Date.now()}`, from: connectFromId, to: nodeId }]);
      }
      setConnectFromId(null);
    }
  };

  const autoLayout = () => {
    const ordered = [...nodes].sort((a, b) => a.x - b.x);
    setNodes(
      ordered.map((n, idx) => ({
        ...n,
        x: 32 + idx * 260,
        y: idx % 2 === 0 ? 110 : 155,
      }))
    );
  };

  const deleteSelectedNode = () => {
    if (!selectedNodeId) return;
    setNodes((prev) => prev.filter((n) => n.id !== selectedNodeId));
    setEdges((prev) => prev.filter((e) => e.from !== selectedNodeId && e.to !== selectedNodeId));
    setSelectedNodeId(null);
  };

  const handleSaveWorkflow = async (): Promise<Workflow | null> => {
    if (nodes.length === 0) {
      notify('Canvas is empty', 'warning', 'Drag at least one node onto the canvas first.');
      return null;
    }
    setSaving(true);
    try {
      const triggerNode = nodes.find((n) => n.type === 'trigger') || nodes[0];
      const condNode = nodes.find((n) => n.type === 'condition');
      const actionNode = nodes.find((n) => n.type === 'email_dispatch' || n.type === 'stage_action') || nodes[nodes.length - 1];
      const payload = {
        name: workflowName.trim() || 'Untitled Pipeline Workflow',
        description: workflowDesc.trim() || 'Visual recruiter automation workflow',
        trigger: triggerNode.title,
        condition: condNode ? condNode.title : 'Always execute',
        action: actionNode.title,
        nodes,
        edges,
      };
      const res = editingWorkflowId
        ? await apiFetch<{ workflow: Workflow }>(`/api/hr/workflows/${editingWorkflowId}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await apiFetch<{ workflow: Workflow }>('/api/hr/workflows', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
      setEditingWorkflowId(res.workflow.id);
      notify(editingWorkflowId ? 'Workflow saved' : 'Visual workflow created', 'success', res.workflow.name);
      onChanged();
      return res.workflow;
    } catch (err) {
      notify('Save failed', 'error', (err as Error).message);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSimulate = async () => {
    let wfId = editingWorkflowId;
    if (!wfId) {
      const saved = await handleSaveWorkflow();
      if (!saved) return;
      wfId = saved.id;
    } else {
      await handleSaveWorkflow();
    }
    setSimulating(true);
    try {
      const res = await apiFetch<{
        workflow: Workflow;
        candidateName: string;
        jobTitle: string;
        emailsDispatched: number;
        steps: SimulationStep[];
      }>(`/api/hr/workflows/${wfId}/simulate`, {
        method: 'POST',
        body: JSON.stringify({ applicationId: simAppId, dispatchEmails }),
      });
      setSimSteps(res.steps);
      notify(
        dispatchEmails
          ? `Workflow executed · ${res.emailsDispatched} email(s) sent`
          : 'Dry-run simulation complete',
        'success',
        `Evaluated against ${res.candidateName}`
      );
      onChanged();
    } catch (err) {
      notify('Simulation failed', 'error', (err as Error).message);
    } finally {
      setSimulating(false);
    }
  };

  const updateSelectedNode = (patch: Partial<WorkflowNode>) => {
    if (!selectedNodeId) return;
    setNodes((prev) => prev.map((n) => (n.id === selectedNodeId ? { ...n, ...patch } : n)));
  };

  const updateSelectedConfig = (patch: Partial<WorkflowNode['config']>) => {
    if (!selectedNodeId) return;
    setNodes((prev) =>
      prev.map((n) => (n.id === selectedNodeId ? { ...n, config: { ...n.config, ...patch } } : n))
    );
  };

  const insertMergeVar = (variable: string) => {
    if (!selectedNode) return;
    updateSelectedConfig({
      emailBody: `${selectedNode.config.emailBody || ''}${variable}`,
    });
  };

  const canvasMinWidth = Math.max(1120, ...nodes.map((n) => n.x + NODE_WIDTH + 90));

  return (
    <div className="space-y-6">
      {/* Studio Top Bar */}
      <div className="rounded-2xl bg-[#072D3C] text-white p-5 border border-[#0D6472]/50 shadow-lg space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-wider text-[#F5C018] font-semibold">
              <Sparkles className="w-3.5 h-3.5" /> Visual Drag-and-Drop Automation Studio
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                value={workflowName}
                onChange={(e) => setWorkflowName(e.target.value)}
                aria-label="Workflow Name"
                className="rounded-lg bg-[#0B3C4E] border border-[#0D6472] px-3 py-1.5 text-base font-bold text-white focus:outline-none focus:border-[#0095D9] sm:w-80"
              />
              <input
                value={workflowDesc}
                onChange={(e) => setWorkflowDesc(e.target.value)}
                aria-label="Workflow Description"
                placeholder="Describe automation goal..."
                className="flex-1 rounded-lg bg-[#0B3C4E] border border-[#0D6472]/70 px-3 py-1.5 text-xs text-[#D5E6ED] focus:outline-none focus:border-[#0095D9]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={autoLayout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-white"
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Auto-Align
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveWorkflow}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#0095D9] hover:bg-[#007BB3] text-white disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : editingWorkflowId ? 'Save Changes' : 'Save Workflow'}
            </button>
          </div>
        </div>

        {/* Templates + Live Simulator Strip */}
        <div className="pt-3 border-t border-white/10 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#9BC4D4] font-semibold">Templates:</span>
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                onClick={() => loadTemplate(tpl)}
                className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[#E6F1F5] text-[11px] font-medium"
              >
                {tpl.name}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={simAppId}
              onChange={(e) => setSimAppId(e.target.value)}
              className="rounded-lg bg-[#0B3C4E] border border-[#0D6472] px-2.5 py-1.5 text-xs text-white"
            >
              {applications.map((a) => (
                <option key={a.id} value={a.id}>
                  Test: {a.candidateName} ({a.matching?.matchPercentage ?? 0}%)
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#D5E6ED] cursor-pointer px-2">
              <input
                type="checkbox"
                checked={dispatchEmails}
                onChange={(e) => setDispatchEmails(e.target.checked)}
                className="accent-[#39B54A]"
              />
              Send Real Email
            </label>
            <button
              type="button"
              disabled={simulating || applications.length === 0}
              onClick={handleSimulate}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-[#39B54A] hover:bg-[#2F9E3F] text-white disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" /> {simulating ? 'Running...' : 'Run & Dispatch'}
            </button>
          </div>
        </div>
      </div>

      {/* Main 3-Column Visual Studio */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT: Draggable Node Palette */}
        <aside className="xl:col-span-2 bg-white rounded-2xl border border-[#DCE7EE] p-3.5 space-y-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#526872] px-1">
            Drag Blocks to Canvas
          </p>
          <div className="space-y-2">
            {PALETTE.map((item) => {
              const meta = NODE_THEME[item.type];
              const Icon = meta.icon;
              return (
                <div
                  key={`${item.type}_${item.title}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/nisi-workflow-node', JSON.stringify(item));
                  }}
                  onClick={() => addNodeAt(item, 60 + ((nodes.length * 48) % 520), 60 + ((nodes.length * 36) % 200))}
                  className={`rounded-xl border ${meta.border} bg-[#F4F8FA]/80 hover:bg-white p-2.5 cursor-grab active:cursor-grabbing transition-all hover:shadow-sm`}
                  title="Drag onto canvas or click to add"
                >
                  <div className="flex items-center gap-2">
                    <span className={`w-6 h-6 rounded-md ${meta.headerBg} text-white flex items-center justify-center shrink-0`}>
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#072D3C] truncate">{item.title}</p>
                      <p className="text-[10px] text-[#526872] truncate">{meta.label}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* CENTER: Dot-Grid Drag & Connect Canvas */}
        <section className="xl:col-span-7 bg-white rounded-2xl border border-[#DCE7EE] overflow-hidden shadow-sm">
          <div className="px-4 py-2.5 border-b border-[#E7F0F5] bg-[#F4F8FA] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#526872]">
            <span>
              <strong className="text-[#072D3C]">Canvas:</strong> Drag nodes to arrange · Click right port{' '}
              <span className="inline-block w-2 h-2 rounded-full bg-[#0095D9]" /> then left port to link
            </span>
            {connectFromId && (
              <button
                type="button"
                onClick={() => setConnectFromId(null)}
                className="text-[#C62427] font-semibold inline-flex items-center gap-1"
              >
                <X className="w-3 h-3" /> Cancel link
              </button>
            )}
          </div>

          <div
            ref={canvasRef}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleCanvasDrop}
            onPointerMove={handlePointerMove}
            onPointerUp={() => setDragNodeId(null)}
            onPointerLeave={() => setDragNodeId(null)}
            className="relative h-[440px] overflow-auto select-none bg-[#F4F8FA]"
            style={{
              backgroundImage: 'radial-gradient(#C8D8E2 1.25px, transparent 1.25px)',
              backgroundSize: '20px 20px',
            }}
          >
            <div className="relative h-[440px]" style={{ width: `${canvasMinWidth}px` }}>
              {/* Curved SVG Connectors */}
              <svg className="absolute inset-0 w-full h-full pointer-events-none">
                {edges.map((edge) => {
                  const fromNode = nodes.find((n) => n.id === edge.from);
                  const toNode = nodes.find((n) => n.id === edge.to);
                  if (!fromNode || !toNode) return null;
                  const x1 = fromNode.x + NODE_WIDTH;
                  const y1 = fromNode.y + NODE_HEIGHT / 2;
                  const x2 = toNode.x;
                  const y2 = toNode.y + NODE_HEIGHT / 2;
                  const cx = Math.max(48, Math.abs(x2 - x1) * 0.45);
                  const d = `M ${x1} ${y1} C ${x1 + cx} ${y1}, ${x2 - cx} ${y2}, ${x2} ${y2}`;
                  const midX = (x1 + x2) / 2;
                  const midY = (y1 + y2) / 2;
                  const activeEdge = stepStatusMap.get(edge.from) === 'passed' || stepStatusMap.get(edge.from) === 'dispatched';
                  return (
                    <g key={edge.id}>
                      <path
                        d={d}
                        fill="none"
                        stroke={activeEdge ? '#39B54A' : '#0D6472'}
                        strokeWidth={activeEdge ? 3 : 2.2}
                        strokeOpacity={activeEdge ? 0.95 : 0.55}
                      />
                      {edge.label && (
                        <g transform={`translate(${midX}, ${midY - 10})`}>
                          <rect x={-32} y={-9} width={64} height={18} rx={4} fill="#FFFFFF" stroke="#DCE7EE" />
                          <text x={0} y={3} textAnchor="middle" fontSize={9.5} fontWeight={600} fill="#072D3C">
                            {edge.label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Edge delete quick dots */}
              {edges.map((edge) => {
                const fromNode = nodes.find((n) => n.id === edge.from);
                const toNode = nodes.find((n) => n.id === edge.to);
                if (!fromNode || !toNode) return null;
                const midX = (fromNode.x + NODE_WIDTH + toNode.x) / 2;
                const midY = (fromNode.y + toNode.y + NODE_HEIGHT) / 2;
                return (
                  <button
                    key={`del_${edge.id}`}
                    type="button"
                    aria-label="Remove connection"
                    onClick={() => setEdges((prev) => prev.filter((e) => e.id !== edge.id))}
                    className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-white border border-[#CBD7DF] text-[#526872] hover:text-[#E02D30] hover:border-[#E02D30] flex items-center justify-center opacity-70 hover:opacity-100"
                    style={{ left: midX, top: midY + 12 }}
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                );
              })}

              {/* Visual Nodes */}
              {nodes.map((node) => {
                const meta = NODE_THEME[node.type];
                const Icon = meta.icon;
                const isSelected = node.id === selectedNodeId;
                const runStatus = stepStatusMap.get(node.id);
                const ringClass =
                  runStatus === 'dispatched' || runStatus === 'passed'
                    ? 'ring-2 ring-[#39B54A]'
                    : runStatus === 'gated'
                      ? 'ring-2 ring-[#F5C018]'
                      : isSelected
                        ? 'ring-2 ring-[#0095D9]'
                        : '';

                return (
                  <div
                    key={node.id}
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).closest('button')) return;
                      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      setDragNodeId(node.id);
                      setDragOffset({ x: e.clientX - rect.left, y: e.clientY - rect.top });
                      setSelectedNodeId(node.id);
                    }}
                    className={`absolute rounded-xl bg-white border ${meta.border} shadow-md cursor-move transition-shadow hover:shadow-lg ${ringClass}`}
                    style={{ left: node.x, top: node.y, width: NODE_WIDTH, minHeight: NODE_HEIGHT }}
                  >
                    {/* Header bar */}
                    <div className={`${meta.headerBg} text-white px-3 py-1.5 rounded-t-[10px] flex items-center justify-between text-[10px] font-bold uppercase tracking-wider`}>
                      <span className="inline-flex items-center gap-1.5">
                        <Icon className="w-3 h-3" /> {meta.label}
                      </span>
                      {runStatus && (
                        <span className="px-1.5 py-0.5 rounded bg-black/25 text-[9px] capitalize">{runStatus}</span>
                      )}
                    </div>
                    {/* Body */}
                    <div className="p-3 space-y-1">
                      <p className="text-xs font-bold text-[#072D3C] leading-snug truncate">{node.title}</p>
                      <p className="text-[11px] text-[#526872] truncate">
                        {node.type === 'condition' && typeof node.config.scoreThreshold === 'number'
                          ? `Rule: Match ≥ ${node.config.scoreThreshold}%`
                          : node.type === 'email_dispatch'
                            ? `To: ${(node.config.recipient || 'candidate').replace('_', ' ')}`
                            : node.type === 'delay'
                              ? `Wait: ${node.config.delayHours ?? 24}h`
                              : node.subtitle}
                      </p>
                    </div>

                    {/* Input port (left) */}
                    <button
                      type="button"
                      aria-label="Connect input"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePortClick(node.id, 'in');
                      }}
                      className={`absolute -left-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 bg-white flex items-center justify-center transition-colors ${
                        connectFromId && connectFromId !== node.id
                          ? 'border-[#39B54A] scale-110'
                          : 'border-[#0D6472]/50 hover:border-[#0095D9]'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#0D6472]" />
                    </button>

                    {/* Output port (right) */}
                    <button
                      type="button"
                      aria-label="Connect output"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePortClick(node.id, 'out');
                      }}
                      className={`absolute -right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 bg-white flex items-center justify-center transition-colors ${
                        connectFromId === node.id
                          ? 'border-[#0095D9] bg-[#0095D9]/20 scale-110'
                          : 'border-[#0095D9] hover:bg-[#0095D9]/15'
                      }`}
                    >
                      <Link2 className="w-2.5 h-2.5 text-[#0095D9]" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* RIGHT: Node Inspector & Email Template Editor */}
        <aside className="xl:col-span-3 bg-white rounded-2xl border border-[#DCE7EE] p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-[#E7F0F5] pb-2.5">
            <h3 className="text-sm font-bold text-[#072D3C]">Node Inspector</h3>
            {selectedNode && (
              <button
                type="button"
                onClick={deleteSelectedNode}
                className="text-xs text-[#C62427] hover:underline inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> Remove
              </button>
            )}
          </div>

          {!selectedNode ? (
            <p className="text-xs text-[#526872] py-6 text-center">
              Click any node on the canvas to configure conditions, stages, or automated email templates.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-[#526872]">Step Title</span>
                <input
                  value={selectedNode.title}
                  onChange={(e) => updateSelectedNode({ title: e.target.value })}
                  className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-1.5 text-sm text-[#072D3C]"
                />
              </label>

              {selectedNode.type === 'condition' && (
                <label className="block space-y-1">
                  <span className="font-semibold text-[#526872]">
                    Minimum Match Score Gate: <strong className="font-mono text-[#072D3C]">{selectedNode.config.scoreThreshold ?? 75}%</strong>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={selectedNode.config.scoreThreshold ?? 75}
                    onChange={(e) => updateSelectedConfig({ scoreThreshold: Number(e.target.value) })}
                    className="w-full accent-[#F5C018]"
                  />
                </label>
              )}

              {selectedNode.type === 'stage_action' && (
                <>
                  <label className="block space-y-1">
                    <span className="font-semibold text-[#526872]">Target Pipeline Stage</span>
                    <select
                      value={selectedNode.config.stageTarget || 'shortlisted'}
                      onChange={(e) => updateSelectedConfig({ stageTarget: e.target.value })}
                      className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-1.5 text-xs text-[#072D3C]"
                    >
                      <option value="eligibility_review">Eligibility Review</option>
                      <option value="screened">Screened</option>
                      <option value="shortlisted">Shortlisted</option>
                      <option value="interview">Interview</option>
                      <option value="assessment">Assessment</option>
                      <option value="offer">Offer</option>
                      <option value="rejected">Rejected (Gated)</option>
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer text-[#072D3C]">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedNode.config.requireApproval)}
                      onChange={(e) => updateSelectedConfig({ requireApproval: e.target.checked })}
                      className="accent-[#0D6472]"
                    />
                    Require human HR approval gate
                  </label>
                </>
              )}

              {selectedNode.type === 'delay' && (
                <label className="block space-y-1">
                  <span className="font-semibold text-[#526872]">Delay Window (hours)</span>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={selectedNode.config.delayHours ?? 24}
                    onChange={(e) => updateSelectedConfig({ delayHours: Number(e.target.value) })}
                    className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-1.5 text-sm text-[#072D3C]"
                  />
                </label>
              )}

              {selectedNode.type === 'email_dispatch' && (
                <div className="space-y-3">
                  <label className="block space-y-1">
                    <span className="font-semibold text-[#526872]">Recipient</span>
                    <select
                      value={selectedNode.config.recipient || 'candidate'}
                      onChange={(e) =>
                        updateSelectedConfig({
                          recipient: e.target.value as 'candidate' | 'hiring_manager' | 'hr_lead',
                        })
                      }
                      className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-1.5 text-xs text-[#072D3C]"
                    >
                      <option value="candidate">Candidate Email</option>
                      <option value="hiring_manager">Hiring Manager</option>
                      <option value="hr_lead">HR Director / Lead</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold text-[#526872]">Email Subject</span>
                    <input
                      value={selectedNode.config.emailSubject || ''}
                      onChange={(e) => updateSelectedConfig({ emailSubject: e.target.value })}
                      className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-1.5 text-xs text-[#072D3C]"
                    />
                  </label>
                  <div className="space-y-1">
                    <span className="font-semibold text-[#526872]">Template Body</span>
                    <div className="flex flex-wrap gap-1 pb-1">
                      {['{{candidateName}}', '{{jobTitle}}', '{{matchScore}}', '{{stage}}'].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => insertMergeVar(v)}
                          className="px-1.5 py-0.5 rounded bg-[#E7F3F8] text-[#0D6472] font-mono text-[10px] hover:bg-[#0095D9]/20"
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={5}
                      value={selectedNode.config.emailBody || ''}
                      onChange={(e) => updateSelectedConfig({ emailBody: e.target.value })}
                      className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] p-2.5 text-xs text-[#072D3C] leading-relaxed"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer text-[#072D3C]">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedNode.config.requireApproval)}
                      onChange={(e) => updateSelectedConfig({ requireApproval: e.target.checked })}
                      className="accent-[#39B54A]"
                    />
                    Hold email for human approval
                  </label>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Live Execution Trace & Rendered Email Preview */}
      {simSteps && (
        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#072D3C] inline-flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#39B54A]" /> Pipeline Simulation &amp; Email Dispatch Trace
            </h3>
            <button
              type="button"
              onClick={() => setSimSteps(null)}
              className="text-xs text-[#526872] hover:text-[#072D3C]"
            >
              Clear Trace
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {simSteps.map((s) => (
              <div key={s.nodeId} className="rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#072D3C] truncate">{s.title}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      s.status === 'dispatched'
                        ? 'bg-[#39B54A]/18 text-[#1E7E30]'
                        : s.status === 'passed'
                          ? 'bg-[#0095D9]/15 text-[#00699B]'
                          : s.status === 'gated'
                            ? 'bg-[#F5C018]/25 text-[#8E6B00]'
                            : 'bg-[#E2E8F0] text-[#475569]'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
                <p className="text-[#526872]">{s.detail}</p>
                {s.emailPreview && (
                  <div className="rounded-lg bg-white border border-[#DCE7EE] p-2.5 space-y-1 mt-1">
                    <p className="font-mono text-[10px] text-[#0D6472]">To: {s.emailPreview.to}</p>
                    <p className="font-semibold text-[#072D3C]">{s.emailPreview.subject}</p>
                    <p className="text-[#526872] whitespace-pre-wrap leading-snug">{s.emailPreview.body}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Saved Workflows Library */}
      <div className="bg-white rounded-2xl border border-[#DCE7EE] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#072D3C]">Saved Automation Workflows ({workflows.length})</h3>
          <button
            type="button"
            onClick={() => {
              setEditingWorkflowId(null);
              setWorkflowName('New Recruiter Pipeline');
              setWorkflowDesc('Custom multi-stage automation');
              setNodes(TEMPLATES[0].nodes.slice(0, 2));
              setEdges(TEMPLATES[0].edges.slice(0, 1));
              setSimSteps(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F4F8FA] border border-[#DCE7EE] text-[#072D3C] hover:border-[#0095D9]"
          >
            <Plus className="w-3.5 h-3.5" /> New Blank Flow
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {workflows.map((w) => (
            <article
              key={w.id}
              className={`rounded-xl border p-4 space-y-2.5 transition-all ${
                editingWorkflowId === w.id
                  ? 'border-[#0095D9] bg-[#0095D9]/5 shadow-sm'
                  : 'border-[#DCE7EE] bg-[#F4F8FA]/60 hover:border-[#0095D9]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <h4 className="text-sm font-bold text-[#072D3C]">{w.name}</h4>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/hr/workflows/${w.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ enabled: !w.enabled }),
                    });
                    onChanged();
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                    w.enabled ? 'bg-[#39B54A]/15 text-[#1E7E30]' : 'bg-[#E2E8F0] text-[#526872]'
                  }`}
                >
                  {w.enabled ? <Play className="w-2.5 h-2.5" /> : <Pause className="w-2.5 h-2.5" />}
                  {w.enabled ? 'Active' : 'Paused'}
                </button>
              </div>
              <p className="text-xs text-[#526872] line-clamp-2">{w.description}</p>
              <p className="text-[11px] font-mono text-[#0D6472]">
                {w.nodes?.length ? `${w.nodes.length} visual nodes` : 'Linear rule'} · {w.runsCount} runs
              </p>
              <div className="flex items-center justify-between pt-2 border-t border-[#E7F0F5]">
                <button
                  type="button"
                  onClick={() => loadWorkflowIntoCanvas(w)}
                  className="text-xs font-semibold text-[#0095D9] hover:underline"
                >
                  Open in Studio
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${w.name}`}
                  onClick={async () => {
                    await apiFetch(`/api/hr/workflows/${w.id}`, { method: 'DELETE' });
                    if (editingWorkflowId === w.id) setEditingWorkflowId(null);
                    notify('Workflow removed', 'success');
                    onChanged();
                  }}
                  className="text-xs text-[#C62427] hover:underline"
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
