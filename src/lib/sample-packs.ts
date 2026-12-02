export interface SamplePack {
  id: string;
  title: string;
  subject: string;
  description: string;
  estimatedMinutes: number;
  content: string;
}

export const SAMPLE_PACKS: SamplePack[] = [
  {
    id: 'raft-consensus',
    title: 'Raft Consensus & Replicated State Machines',
    subject: 'Distributed Systems',
    description:
      'Leader election, randomized timeouts, log replication, commitIndex vs term rules, and safety invariants.',
    estimatedMinutes: 8,
    content: `# Raft Consensus Algorithm

## 1. Purpose and Decomposition
Raft is a consensus algorithm designed to manage a replicated log across a cluster of servers (typically 3, 5, or 7 nodes) so they operate as a fault-tolerant replicated state machine. Raft achieves understandability by decomposing consensus into three relatively independent subproblems: Leader Election, Log Replication, and Safety.

Unlike Paxos, which allows any node to propose values independently, Raft enforces a strong leader model: all client writes must flow through the single elected leader, and log entries always flow strictly from the leader to followers.

## 2. Server States and Terms
At any given time, every Raft server is in one of three states:
- **Leader**: Handles all client requests, appends commands to its local log, replicates entries via \`AppendEntries\` RPCs, and advances the \`commitIndex\`.
- **Follower**: Completely passive; issues no RPCs on its own and simply responds to \`RequestVote\` and \`AppendEntries\` RPCs from leaders and candidates.
- **Candidate**: A follower whose election timeout expired without hearing a valid heartbeat, now soliciting votes to become the new leader.

Time in Raft is divided into monotonically increasing logical integers called **Terms** (analogous to Lamport clocks). Each term begins with an election. If a candidate wins a majority of votes, it serves as leader for the rest of that term. If a split vote occurs, the term ends with no leader and a new term begins immediately. Every RPC includes the sender's \`currentTerm\`; if a server discovers its own term is stale (smaller than the RPC's term), it immediately updates its \`currentTerm\` and reverts to Follower state.

## 3. Leader Election and Split Votes
Followers expect periodic empty \`AppendEntries\` RPCs (heartbeats) from the leader. If a follower receives no communication within its **election timeout** (typically randomized between 150ms and 300ms), it assumes there is no viable leader and starts an election:
1. Increments \`currentTerm\`.
2. Transitions to Candidate state.
3. Votes for itself.
4. Sends \`RequestVote\` RPCs in parallel to all other servers.

Each server votes for at most one candidate per term on a first-come, first-served basis, persisted to stable storage before replying. Importantly, a voter **rejects** a \`RequestVote\` if the candidate's log is less up-to-date than the voter's own log. Log up-to-dateness is determined first by comparing the **term of the last log entry** (higher term wins), and if the terms are equal, by whichever log is **longer** (higher index).

Why randomize election timeouts? If all nodes started elections simultaneously after a leader crash, they could split the votes evenly forever. Randomized timeouts ensure one node usually times out first, gathers a majority, and sends heartbeats before others start elections.

## 4. Log Replication and Consistency Check
Once elected, a leader accepts client commands, appends each command as a log entry containing \`(term, index, command)\`, and issues \`AppendEntries\` RPCs in parallel.

Every \`AppendEntries\` RPC carries \`prevLogIndex\` and \`prevLogTerm\` — the index and term of the entry immediately preceding the new entries. A follower accepts the new entries **only** if its log already contains an entry at \`prevLogIndex\` whose term matches \`prevLogTerm\`. If there is a mismatch, the follower rejects the RPC, and the leader decrements \`nextIndex\` for that follower and retries until their logs converge. Once a matching point is found, the follower deletes any conflicting uncommitted entries after \`prevLogIndex\` and appends the leader's entries.

Notice a crucial distinction: **replicated does not mean committed**. An entry is considered **committed** only when the leader has replicated it to a **majority** of servers *and* an entry from the leader's **current term** is stored on a majority.

## 5. Safety Invariant: Why Leaders Never Commit Old-Term Entries Directly
A subtle and frequently misunderstood rule in Raft (Section 5.4.2): a leader **never** commits log entries from *previous* terms merely by counting replicas! Even if an old-term entry is stored on a majority of servers, it can still be overwritten by a future leader unless a current-term entry is committed after it.

Why? Suppose Server S1 (Leader in Term 2) writes an entry at index 2 and crashes before replicating it widely. Later S5 becomes leader in Term 3, writes a different entry at index 2, and crashes. S1 comes back, wins Term 4 (because its log has Term 2? No, if S1 gets elected in Term 4 with an entry from Term 2 replicated on 3 of 5 nodes, S5 could still win Term 5 if S5's last entry is from Term 3 > Term 2, and overwrite index 2 on all nodes!). Therefore, Raft requires a leader to commit entries from previous terms **indirectly**: once the leader replicates an entry from its *current* term onto a majority, that current-term entry commits, and by the Log Matching Property, all preceding entries (including old-term entries) become safely committed too.

## 6. Network Partitions and Split-Brain Prevention
Raft prevents split-brain (two leaders committing conflicting values in the same term) via the **Quorum Intersection Property**. Because both elections and commits require a majority (> N/2) of nodes, any two majorities must overlap in at least one server. If a network partition isolates an old leader in the minority side (say 2 of 5 nodes), that isolated leader cannot reach a majority to commit new writes — client writes to the minority leader hang uncommitted until the partition heals or the client times out and retries against the majority partition's new leader. Meanwhile, stale reads on an old partitioned leader are prevented only if the leader confirms it is still leader via a round of heartbeats (ReadIndex) before serving linearizable reads.`,
  },
  {
    id: 'ml-generalization',
    title: 'Regularization, Bias-Variance & Optimization',
    subject: 'Machine Learning',
    description:
      'Bias-variance decomposition, L1 vs L2 geometry & sparsity, gradient descent conditioning, and validation leakage.',
    estimatedMinutes: 7,
    content: `# Generalization, Regularization & Optimization

## 1. The Bias-Variance Tradeoff
When evaluating a supervised model trained on a finite dataset $D$, expected squared prediction error at an unseen test point $x$ decomposes into three irreducible/reducible components:
\`Expected Error = Bias^2 + Variance + Irreducible Noise (sigma^2)\`.

- **Bias** measures systematic error from overly restrictive model assumptions (underfitting). A linear model fit to a quadratic boundary has high bias regardless of how much training data you add.
- **Variance** measures sensitivity of the learned function to random fluctuations in the specific training sample $D$ (overfitting). High-capacity models (deep unregularized trees, high-degree polynomials) fit noise in $D$ and fluctuate wildly across resamples.
- **Irreducible Noise** comes from unmeasured variables or intrinsic stochasticity in labels; no model can reduce it below $\sigma^2$.

Crucially, **training error is NOT a reliable proxy for generalization**. As model capacity increases, training error decreases monotonically toward zero, whereas test error traces a U-shaped curve (in classical regimes), rising once variance overwhelms bias reduction.

## 2. L2 (Ridge) vs. L1 (Lasso) Regularization
Regularization adds a penalty $\lambda R(w)$ to the empirical loss $L(w)$ to constrain effective model capacity and lower variance at the cost of a small increase in bias.

### L2 Regularization (Ridge)
Objective: \`L(w) + lambda * sum(w_i^2)\`.
- **Gradient effect**: The derivative of $\lambda w_i^2$ is $2\lambda w_i$, so every gradient step applies **weight decay**, shrinking weights proportionally toward zero ($w \leftarrow (1 - 2\eta\lambda)w - \eta \nabla L$).
- **Correlated features**: Ridge distributes weight evenly across correlated predictors rather than picking one arbitrarily, which stabilizes matrix inversion $(X^T X + \lambda I)^{-1}$ when $X^T X$ is singular or ill-conditioned.
- **Sparsity**: L2 shrinks weights asymptotically toward zero, **not** to exact zero. It does not perform automatic feature selection.

### L1 Regularization (Lasso)
Objective: \`L(w) + lambda * sum(|w_i|)\`.
- **Geometric intuition**: Minimizing loss subject to an L1 budget $\|w\|_1 \le t$ constrains weights inside a diamond/cross-polytope whose sharp corners lie directly on the coordinate axes. Contours of a convex loss are statistically likely to intersect the diamond at a corner, forcing one or more coordinates to **exact zero** ($w_j = 0$).
- **Gradient intuition**: The subgradient away from zero has constant magnitude $\pm \lambda$, pushing small weights all the way across zero where the non-differentiable kink traps them, unlike L2 whose restoring force vanishes linearly as $w_i \to 0$.
- **Caveat**: When two features are highly collinear, L1 arbitrarily picks one and zeros the other, making feature selection unstable across resamples. Elastic Net combines L1 + L2 to get both sparsity and grouped stability.

## 3. Feature Scaling, Conditioning & Gradient Descent
Why must input features be standardized (zero mean, unit variance) before applying L1/L2 regularization or running first-order gradient descent?

1. **Fairness of penalty**: Regularization penalizes weight magnitudes $\|w\|$. If Feature A is measured in kilometers ($x_A \in [0.001, 0.01]$) and Feature B in meters ($x_B \in [1, 10]$), $w_A$ must be $1000\times$ larger than $w_B$ for the same physical effect. An unscaled L2 penalty crushes $w_A$ unfairly while leaving $w_B$ untouched.
2. **Loss landscape conditioning**: Features on wildly different scales stretch the quadratic loss contours into narrow, elongated ellipses (high condition number $\kappa = \lambda_{\max}/\lambda_{\min}$). Vanilla gradient descent oscillates back and forth across the steep narrow walls while creeping slowly along the flat valley floor. Standardizing features makes contours more spherical, enabling larger learning rates and faster convergence.

Note that **tree-based models** (Decision Trees, Random Forests, XGBoost) are invariant to monotonic transformations of individual features and generally do *not* need feature scaling, whereas distance-based models (k-NN, SVM with RBF kernel), linear models with regularization, and neural networks do.

## 4. Data Leakage in Cross-Validation
A common fatal mistake in ML evaluation is computing preprocessing statistics (such as standardization mean/variance, PCA components, target encoding, or feature selection) on the **entire dataset** before splitting into train and validation/test folds.

When you normalize before splitting, test-set mean and variance leak into the training pipeline, producing optimistically biased validation scores that fail to hold up in production. The strict rule: **every data-dependent transformation (scalers, imputers, encoders, SMOTE resampling) must be fit ONLY on the training fold and applied with \`.transform()\` to the validation/test fold**, typically encapsulated inside a pipeline.`,
  },
  {
    id: 'cellular-respiration',
    title: 'Oxidative Phosphorylation & Chemiosmosis',
    subject: 'Cellular Biology',
    description:
      'Electron transport chain redox gradient, proton-motive force, ATP synthase rotor mechanics, and uncouplers vs inhibitors.',
    estimatedMinutes: 7,
    content: `# Oxidative Phosphorylation & Chemiosmosis

## 1. Overview: Separating Oxidation from Phosphorylation
In eukaryotic cells, the vast majority of ATP during aerobic respiration is generated in the inner mitochondrial membrane via **oxidative phosphorylation**, which couples two distinct processes:
1. **The Electron Transport Chain (ETC)**: Exergonic transfer of electrons from reduced cofactors (\`NADH\` and \`FADH2\`) through multi-protein complexes to molecular oxygen ($O_2$).
2. **Chemiosmosis**: Endergonic synthesis of ATP by **ATP synthase** driven by the electrochemical proton ($H^+$) gradient across the inner mitochondrial membrane.

Crucially, the ETC does **not** directly phosphorylate ADP! Instead, it converts redox energy into a transmembrane **proton-motive force** ($\Delta p$), which ATP synthase then harvests.

## 2. Complexes I–IV and the NADH vs. FADH2 Difference
The inner mitochondrial membrane is impermeable to protons and houses four major electron-carrying complexes (I, II, III, IV) plus two mobile carriers (**Ubiquinone / Coenzyme Q** in the lipid bilayer and **Cytochrome c** in the intermembrane space):

- **Complex I (NADH dehydrogenase)**: Accepts 2 electrons from \`NADH\`, oxidizes it to \`NAD+\`, passes electrons to Ubiquinone (reducing it to ubiquinol, $QH_2$), and **pumps 4 $H^+$** from the mitochondrial matrix into the intermembrane space.
- **Complex II (Succinate dehydrogenase)**: Also participates directly in the citric acid cycle. Accepts electrons from \`FADH2\` (via succinate oxidation) and transfers them to Ubiquinone. **Critical fact: Complex II does NOT pump any protons across the membrane!** Because electrons from \`FADH2\` bypass Complex I, each \`FADH2\` results in fewer protons pumped (6 $H^+$ total via Complexes III and IV) compared to \`NADH\` (10 $H^+$ total via Complexes I, III, and IV), yielding roughly **1.5 ATP per FADH2 vs. 2.5 ATP per NADH**.
- **Complex III (Cytochrome bc1 complex)**: Transfers electrons from $QH_2$ to water-soluble Cytochrome c via the Q-cycle, pumping **4 $H^+$** into the intermembrane space.
- **Complex IV (Cytochrome c oxidase)**: Transfers electrons from Cytochrome c to the **terminal electron acceptor, $O_2$**, reducing it to $H_2O$ ($1/2 O_2 + 2H^+ + 2e^- \to H_2O$) while pumping **2 $H^+$**.

Notice that electrons flow spontaneously in order of **increasing standard reduction potential** (stronger affinity for electrons), with $O_2$ at the bottom as the strongest electron puller.

## 3. Proton-Motive Force and ATP Synthase Mechanics
Pumping protons out of the matrix creates an electrochemical gradient called the **proton-motive force**, composed of two parts:
1. **Chemical gradient ($\Delta \text{pH}$)**: Higher $[H^+]$ (lower pH) in the intermembrane space than in the matrix.
2. **Electrical potential ($\Delta \Psi$)**: Net positive charge outside (intermembrane space) and net negative charge inside (matrix).

**ATP Synthase ($F_0 F_1$ complex)** acts as a nanoscale rotary motor:
- The **$F_0$ domain** spans the inner membrane and forms a proton channel. Protons flow down their electrochemical gradient back into the matrix, rotating the c-ring and central $\gamma$-stalk.
- The **$F_1$ domain** protrudes into the matrix and contains three catalytic $\beta$-subunits. Mechanical rotation of the asymmetric $\gamma$-stalk forces conformational changes in the $\beta$-subunits (binding ADP + $P_i$, catalyzing ATP formation, and releasing tightly bound ATP). Thus, energy from the proton gradient is primarily needed to **release** newly synthesized ATP from the catalytic site!

## 4. ETC Inhibitors vs. Chemical Uncouplers (Classic Exam Trap)
Students frequently confuse **ETC inhibitors** (like cyanide or rotenone) with **uncouplers** (like 2,4-dinitrophenol / DNP or physiological UCP1 thermogenin in brown fat):

- **ETC Inhibitors (e.g., Cyanide blocks Complex IV; Rotenone blocks Complex I)**:
  - Electron flow stops completely -> Oxygen consumption **stops** -> Proton pumping stops -> Gradient collapses -> ATP synthesis **stops**.
  - Because $O_2$ cannot accept electrons, upstream carriers remain trapped in their reduced state.

- **ATP Synthase Inhibitors (e.g., Oligomycin blocks the $F_0$ proton channel)**:
  - Protons cannot flow back into the matrix through ATP synthase -> ATP synthesis **stops** -> Proton gradient builds up to a maximum back-pressure -> Back-pressure stalls the ETC -> Oxygen consumption **stops** (unless an uncoupler is added!).

- **Chemical Uncouplers (e.g., DNP, UCP1/Thermogenin)**:
  - Uncouplers insert into the inner mitochondrial membrane and act as **protonophores**, allowing $H^+$ to leak freely back into the matrix, **bypassing ATP synthase**.
  - Effect: The proton gradient collapses -> ATP synthesis **stops** (or drops sharply).
  - **Key contrast**: Because back-pressure is removed, the ETC runs at **maximum speed**! NADH oxidation and **$O_2$ consumption INCREASE**, and all the released free energy dissipates as **heat** (which is why DNP causes dangerous hyperthermia and why UCP1 generates non-shivering thermogenesis in brown adipose tissue).`,
  },
];
