import QtQuick

ApiStrategy {
    property bool isReasoning: false
    property var toolCalls: [] // Arrive in fragments, joined by index
    
    function buildEndpoint(model: AiModel): string {
        // console.log("[AI] Endpoint: " + model.endpoint);
        return model.endpoint;
    }

    function buildRequestData(model: AiModel, messages, systemPrompt: string, temperature: real, tools: list<var>, filePath: string) {
        let baseData = {
            "model": model.model,
            "messages": [
                {role: "system", content: systemPrompt},
                ...messages.reduce((all, message) => {
                    const actions = message.actions ?? [];
                    if (actions.length === 0) return all.concat([{ "role": message.role, "content": message.rawContent }]);
                    const results = actions.map(a => a.result).join("\n");
                    if (tools.length === 0) return all.concat([{ "role": message.role, "content": message.rawContent || results }]);
                    // Replay as real tool calls, or the model learns to fake them as text
                    return all.concat([{
                        "role": "assistant",
                        "content": message.rawContent,
                        "tool_calls": actions.map(a => ({ "id": a.id, "type": "function", "function": { "name": a.name, "arguments": JSON.stringify(a.args) } }))
                    }], actions.map(a => ({ "role": "tool", "tool_call_id": a.id, "content": a.result })));
                }, []),
            ],
            "stream": true,
            "temperature": temperature,
        };
        if (tools.length > 0) baseData.tools = tools;
        return model.extraParams ? Object.assign({}, baseData, model.extraParams) : baseData;
    }

    function buildAuthorizationHeader(apiKeyEnvVarName: string): string {
        return `-H "Authorization: Bearer \$\{${apiKeyEnvVarName}\}"`;
    }

    function parseResponseLine(line, message) {
        // Remove 'data: ' prefix if present and trim whitespace
        let cleanData = line.trim();
        if (cleanData.startsWith("data:")) {
            cleanData = cleanData.slice(5).trim();
        }

        // console.log("[AI] OpenAI: Data:", cleanData);
        
        // Handle special cases
        if (!cleanData || cleanData.startsWith(":")) return {};
        if (cleanData === "[DONE]") {
            return { finished: true };
        }
        
        // Real stuff
        try {
            const dataJson = JSON.parse(cleanData);

            // Error response handling
            if (dataJson.error) {
                const errorMsg = `**Error**: ${dataJson.error.message || JSON.stringify(dataJson.error)}`;
                message.rawContent += errorMsg;
                message.content += errorMsg;
                return { finished: true };
            }

            for (const part of (dataJson.choices?.[0]?.delta?.tool_calls ?? [])) {
                const i = part.index ?? 0;
                if (!toolCalls[i]) toolCalls[i] = { "id": "", "name": "", "args": "" };
                if (part.id) toolCalls[i].id = part.id;
                if (part.function?.name) toolCalls[i].name = part.function.name;
                toolCalls[i].args += part.function?.arguments ?? "";
            }

            let newContent = "";

            const responseContent = dataJson.choices[0]?.delta?.content || dataJson.message?.content;
            const responseReasoning = dataJson.choices[0]?.delta?.reasoning || dataJson.choices[0]?.delta?.reasoning_content;

            if (responseContent && responseContent.length > 0) {
                if (isReasoning) {
                    isReasoning = false;
                    const endBlock = "\n\n</think>\n\n";
                    message.content += endBlock;
                    message.rawContent += endBlock;
                }
                newContent = responseContent;
            } else if (responseReasoning && responseReasoning.length > 0) {
                if (!isReasoning) {
                    isReasoning = true;
                    const startBlock = "\n\n<think>\n\n";
                    message.rawContent += startBlock;
                    message.content += startBlock;
                }
                newContent = responseReasoning;
            }

            message.content += newContent;
            message.rawContent += newContent;

            // Usage metadata
            if (dataJson.usage) {
                return {
                    tokenUsage: {
                        input: dataJson.usage.prompt_tokens ?? -1,
                        output: dataJson.usage.completion_tokens ?? -1,
                        total: dataJson.usage.total_tokens ?? -1
                    }
                };
            }

            if (dataJson.done) {
                return { finished: true };
            }
            
        } catch (e) {
            console.log("[AI] OpenAI: Could not parse line: ", e);
            message.rawContent += line;
            message.content += line;
        }
        
        return {};
    }
    
    function onRequestFinished(message) {
        const calls = toolCalls.filter(c => c && c.name.length > 0);
        toolCalls = [];
        return { toolCalls: calls };
    }
    
    function reset() {
        isReasoning = false;
        toolCalls = [];
    }

}
