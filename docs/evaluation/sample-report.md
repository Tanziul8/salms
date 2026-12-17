# Search evaluation (20 queries, k=5)

| Method | Precision@5 | Recall@5 | MRR | Zero-result rate | Avg ms/query |
|---|---|---|---|---|---|
| Baseline keyword search | 0.04 | 0.20 | 0.20 | 80% | 16 |
| Assistant retrieval (no AI) | 0.25 | 0.95 | 0.97 | 0% | 6 |

## Per query (reciprocal rank, top 3 results)

| Method | Query | RR | Top results |
|---|---|---|---|
| Baseline keyword search | I have an electronics exam tomorrow; suggest introductory books available in the library | 0 | — |
| Baseline keyword search | beginner python programming | 1.0 | Python Crash Course |
| Baseline keyword search | books about databases and SQL | 0 | — |
| Baseline keyword search | need help with calculus derivatives and integrals | 0 | — |
| Baseline keyword search | operating systems processes and memory management | 0 | — |
| Baseline keyword search | machine learning and artificial intelligence textbook | 0 | — |
| Baseline keyword search | how does the internet work, TCP/IP protocols | 0 | — |
| Baseline keyword search | statistics and probability for engineering students | 0 | — |
| Baseline keyword search | introductory physics mechanics and waves | 0 | — |
| Baseline keyword search | quantum mechanics and relativity basics | 0 | — |
| Baseline keyword search | marketing and branding course | 0 | — |
| Baseline keyword search | supply and demand economics | 1.0 | Principles of Economics |
| Baseline keyword search | contract law | 1.0 | Introduction to the Law of Contract |
| Baseline keyword search | bengali poetry | 1.0 | Gitanjali |
| Baseline keyword search | logic gates and flip-flops | 0 | — |
| Baseline keyword search | feedback control and stability | 0 | — |
| Baseline keyword search | fourier transform signal processing | 0 | — |
| Baseline keyword search | op-amp amplifier circuit design | 0 | — |
| Baseline keyword search | sorting algorithms and graph search | 0 | — |
| Baseline keyword search | how to write maintainable code | 0 | — |
| Assistant retrieval (no AI) | I have an electronics exam tomorrow; suggest introductory books available in the library | 1.0 | Electronic Devices and Circuit Theory; The Art of Electronics; Microelectronic Circuits |
| Assistant retrieval (no AI) | beginner python programming | 1.0 | Python Crash Course; Introduction to Algorithms |
| Assistant retrieval (no AI) | books about databases and SQL | 1.0 | Database System Concepts |
| Assistant retrieval (no AI) | need help with calculus derivatives and integrals | 1.0 | Thomas' Calculus |
| Assistant retrieval (no AI) | operating systems processes and memory management | 1.0 | Operating System Concepts; Management; Power System Analysis |
| Assistant retrieval (no AI) | machine learning and artificial intelligence textbook | 1.0 | Artificial Intelligence: A Modern Approach; Constitutional and Administrative Law; Database System Concepts |
| Assistant retrieval (no AI) | how does the internet work, TCP/IP protocols | 1.0 | Computer Networking: A Top-Down Approach; Fundamentals of Electric Circuits |
| Assistant retrieval (no AI) | statistics and probability for engineering students | 1.0 | Probability and Statistics for Engineers and Scientists; Advanced Engineering Mathematics; Engineering Mechanics: Statics |
| Assistant retrieval (no AI) | introductory physics mechanics and waves | 1.0 | Fundamentals of Physics; Concepts of Modern Physics; Engineering Mechanics: Statics |
| Assistant retrieval (no AI) | quantum mechanics and relativity basics | 0.5 | Engineering Mechanics: Statics; Concepts of Modern Physics; Fundamentals of Physics |
| Assistant retrieval (no AI) | marketing and branding course | 1.0 | Principles of Marketing; Python Crash Course; Fundamentals of Electric Circuits |
| Assistant retrieval (no AI) | supply and demand economics | 1.0 | Principles of Economics |
| Assistant retrieval (no AI) | contract law | 1.0 | Introduction to the Law of Contract; Constitutional and Administrative Law |
| Assistant retrieval (no AI) | bengali poetry | 1.0 | Gitanjali |
| Assistant retrieval (no AI) | logic gates and flip-flops | 1.0 | Digital Design |
| Assistant retrieval (no AI) | feedback control and stability | 1.0 | Control Systems Engineering |
| Assistant retrieval (no AI) | fourier transform signal processing | 1.0 | Signals and Systems; Advanced Engineering Mathematics; Operating System Concepts |
| Assistant retrieval (no AI) | op-amp amplifier circuit design | 1.0 | Microelectronic Circuits; Electronic Devices and Circuit Theory; Fundamentals of Electric Circuits |
| Assistant retrieval (no AI) | sorting algorithms and graph search | 1.0 | Introduction to Algorithms; Artificial Intelligence: A Modern Approach |
| Assistant retrieval (no AI) | how to write maintainable code | 1.0 | Clean Code |
