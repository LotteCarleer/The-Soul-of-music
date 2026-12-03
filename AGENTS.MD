## Git commit messages

- Use Conventional Commits for all commit messages. See [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) for more information.
- Every commit related to an issue must include `Refs #<issue-number>`.
- The commit that closes an issue must include `Fixes #<issue-number>`.
- The closing commit must also include our own reflection about the completed issue.
- When starting work on an issue, update its status on the project board to `In progress`.
- Keep commits focused and use clear, descriptive messages.
- Never commit directly to `main`. Work on the appropriate feature branch and use pull requests.

## Shader syntax
Use tsl in three.js 

## Security guidelines
Never commit secrets to the repository. This includes API keys, passwords, and any other sensitive information. Use environment variables or secure vaults to manage secrets.


## Claude Code communication & collaboration

- Involve us in important development decisions by asking questions directly in the chat.
- Use the `AskUserQuestion` tool when clarification or input is needed.
- Ask clear, specific questions and provide options when useful.
- Wait for our input before making important decisions when requirements are unclear.
- Work independently on smaller tasks with clear requirements.
- Explain important technical decisions briefly and take our feedback into account.
- Avoid assumptions and unnecessary changes outside the scope of the task.